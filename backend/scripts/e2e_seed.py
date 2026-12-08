"""E2E 冒烟测试种子：重建 .e2e 临时库并写入确定性数据。

由 frontend/playwright.config.ts 在启动 uvicorn 前调用，与测试后端共用同一组
环境变量（DATABASE_URL 指向 backend/.e2e/e2e.db）。拒绝在非 e2e 库上运行，
避免误伤开发数据库。
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))  # 允许 `python scripts/e2e_seed.py` 直接运行

from app.config import settings
from app.db import Base, SessionLocal, engine, init_db
from app.matching.pipeline import explanation_fingerprint
from app.matching.rules import score_resume_job
from app.models import Company, Job, MatchExplanation, Resume, User
from app.security import hash_password

# 与 frontend/e2e/journey.spec.ts 中的常量保持一致
PASSWORD = "demo1234"
SEEKER_USERNAME = "e2e-seeker"
EMPLOYER_USERNAME = "e2e-hr"
COMPANY_NAME = "E2E测试公司"
JOB_TITLE = "E2E 后端工程师"
SEEKER_NAME = "测试候选人"

EMBEDDING = [0.1] * 8

RESUME_STRUCTURED = {
    "name": SEEKER_NAME,
    "title": "Python 后端开发工程师",
    "skills": ["Python", "FastAPI", "MySQL", "Redis", "Docker"],
    "years_of_experience": 3,
    "education": [
        {"school": "复旦大学", "degree": "本科", "major": "计算机", "period": "2016-2020"}
    ],
    "work_experience": [
        {
            "company": "某互联网公司",
            "role": "后端工程师",
            "period": "2020-2023",
            "highlights": ["负责订单系统 API 开发与性能优化"],
        }
    ],
    "expectations": {
        "locations": ["上海"],
        "salary_min": 20,
        "salary_max": 35,
        "job_types": ["全职"],
    },
}


def main() -> None:
    if "e2e" not in settings.database_url:
        sys.exit(f"拒绝执行：DATABASE_URL 不是 e2e 专用库（{settings.database_url}）")

    # SQLite 不会自动建目录
    if settings.database_url.startswith("sqlite:///"):
        db_path = Path(settings.database_url[len("sqlite:///") :])
        db_path.parent.mkdir(parents=True, exist_ok=True)
    Path(settings.upload_dir).mkdir(parents=True, exist_ok=True)

    Base.metadata.drop_all(bind=engine)
    init_db()

    with SessionLocal() as db:
        employer = User(
            username=EMPLOYER_USERNAME,
            password_hash=hash_password(PASSWORD),
            role="employer",
            display_name="招聘方小王",
        )
        seeker = User(
            username=SEEKER_USERNAME,
            password_hash=hash_password(PASSWORD),
            role="seeker",
            display_name=SEEKER_NAME,
        )
        db.add_all([employer, seeker])
        db.flush()

        company = Company(
            owner_user_id=employer.id,
            name=COMPANY_NAME,
            industry="互联网",
            description="E2E 冒烟测试专用公司。",
        )
        db.add(company)
        db.flush()

        job = Job(
            company_id=company.id,
            title=JOB_TITLE,
            description="负责后端服务与 API 开发，参与系统设计与性能优化。",
            required_skills=["Python", "FastAPI", "MySQL"],
            preferred_skills=["Docker", "Redis"],
            experience_min=3,
            experience_max=5,
            location="上海",
            category="技术研发",
            job_type="全职",
            salary_min=25,
            salary_max=35,
            status="open",
            embedding=EMBEDDING,
        )
        resume = Resume(
            user_id=seeker.id,
            raw_text="测试候选人，Python 后端工程师，3 年经验，熟悉 FastAPI/MySQL/Redis/Docker。",
            structured=RESUME_STRUCTURED,
            embedding=EMBEDDING,
            source="paste",
        )
        db.add_all([job, resume])
        db.commit()
        # 刷新后再算指纹：Float 列落库会 int→float，必须按读取时的值计算才能命中缓存
        db.refresh(job)
        db.refresh(resume)

        # 预置匹配解读缓存：E2E 环境没有真实 LLM 密钥，命中指纹即不触网
        db.add(
            MatchExplanation(
                resume_id=resume.id,
                job_id=job.id,
                fingerprint=explanation_fingerprint(resume, job),
                match_score=score_resume_job(resume.structured, job)["total"],
                explanation={
                    "summary": "技能与年限均匹配，是合适的候选人。",
                    "reasons": ["核心技能全部覆盖", "工作年限符合要求"],
                    "gaps": [],
                    "suggestions": ["面试时可深入考察系统设计能力"],
                },
            )
        )
        db.commit()

        print(
            f"e2e seed 完成：seeker={SEEKER_USERNAME} employer={EMPLOYER_USERNAME} "
            f"job={JOB_TITLE!r} db={settings.database_url}"
        )


if __name__ == "__main__":
    main()
