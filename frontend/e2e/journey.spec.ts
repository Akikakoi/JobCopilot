import { expect, test, type Page } from "@playwright/test";

// 与 backend/scripts/e2e_seed.py 中的常量保持一致
const SEEKER = { username: "e2e-seeker", password: "demo1234" };
const EMPLOYER = { username: "e2e-hr", password: "demo1234" };
const COMPANY_NAME = "E2E测试公司";
const JOB_TITLE = "E2E 后端工程师";
const SEEKER_NAME = "测试候选人";
const SEEKER_MSG = "你好，我想了解这个岗位的技术栈";
const EMPLOYER_REPLY = "收到，我们下周约面试聊";
const BACKEND_URL = "http://127.0.0.1:8000";

async function login(page: Page, username: string, password: string) {
  await page.goto("/login");
  await page.getByPlaceholder("用户名").fill(username);
  await page.getByPlaceholder("密码").fill(password);
  await page.getByRole("button", { name: "登录" }).click();
}

test.describe.serial("黄金链路", () => {
  test("求职者：登录 → 智能匹配 → 投递 → 站内消息", async ({ page }) => {
    await login(page, SEEKER.username, SEEKER.password);
    await expect(page).toHaveURL(/\/seeker\/jobs/);

    // 智能匹配 tab（默认）展示种子岗位卡片，点击在新标签页打开详情
    const jobCard = page.getByText(JOB_TITLE).first();
    await expect(jobCard).toBeVisible();
    const popupPromise = page.waitForEvent("popup");
    await jobCard.click();
    const detail = await popupPromise;

    await detail.waitForURL(/\/seeker\/jobs\/\d+/);
    await expect(detail.getByRole("heading", { name: JOB_TITLE })).toBeVisible();
    await expect(detail.getByText(COMPANY_NAME).first()).toBeVisible();

    // 投递：打开弹窗 → 确认投递 → 成功提示 → 查看我的投递
    await detail.getByRole("button", { name: "投递简历" }).click();
    await expect(detail.getByText(`投递「${JOB_TITLE}」`)).toBeVisible();
    await detail.getByRole("button", { name: "确认投递" }).click();
    await expect(detail.getByText("投递成功")).toBeVisible();
    await detail.getByRole("button", { name: "查看我的投递" }).click();

    await expect(detail).toHaveURL(/\/seeker\/applications/);
    await expect(detail.getByRole("heading", { name: "我的投递" })).toBeVisible();
    await expect(detail.getByText(JOB_TITLE).first()).toBeVisible();
    await expect(detail.getByText("已投递").first()).toBeVisible();

    // 站内消息：投递自动创建会话，发送一条消息
    await page.goto("/seeker/messages");
    await expect(page.getByText(COMPANY_NAME).first()).toBeVisible();
    const input = page.getByPlaceholder(/输入消息/);
    await input.fill(SEEKER_MSG);
    await input.press("Enter");
    await expect(page.getByText(SEEKER_MSG).first()).toBeVisible();
  });

  test("招聘方：候选人看板 → 回复消息", async ({ page, request }) => {
    await login(page, EMPLOYER.username, EMPLOYER.password);
    await expect(page).toHaveURL(/\/employer\/jobs/);

    // 候选人看板出现刚投递的候选人
    await page.goto("/employer/board");
    await expect(page.getByText(SEEKER_NAME).first()).toBeVisible();

    // 消息页能看到求职者的消息并回复
    await page.goto("/employer/messages");
    await expect(page.getByText(SEEKER_NAME).first()).toBeVisible();
    await expect(page.getByText(SEEKER_MSG).first()).toBeVisible();
    const input = page.getByPlaceholder(/输入消息/);
    await input.fill(EMPLOYER_REPLY);
    await input.press("Enter");
    await expect(page.getByText(EMPLOYER_REPLY).first()).toBeVisible();

    // 通过 API 复核回复已持久化到会话
    const loginRes = await request.post(`${BACKEND_URL}/api/auth/login`, {
      data: { username: EMPLOYER.username, password: EMPLOYER.password },
    });
    const token = (await loginRes.json()).data.access_token;
    const headers = { Authorization: `Bearer ${token}` };
    const conversations = await request.get(`${BACKEND_URL}/api/conversations`, { headers });
    const items = (await conversations.json()).data.items as { id: number }[];
    expect(items.length).toBeGreaterThan(0);
    const messagesRes = await request.get(
      `${BACKEND_URL}/api/conversations/${items[0].id}/messages?limit=100`,
      { headers },
    );
    const messages = (await messagesRes.json()).data.items as { content: string }[];
    expect(messages.some((message) => message.content === EMPLOYER_REPLY)).toBe(true);
  });

  test("登录失败：错误密码给出提示", async ({ page }) => {
    await login(page, SEEKER.username, "wrong-password");
    await expect(page.getByText("用户名或密码错误")).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });
});
