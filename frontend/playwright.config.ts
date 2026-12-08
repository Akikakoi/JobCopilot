import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";

const frontendDir = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(frontendDir, "../backend");

const FRONTEND_URL = "http://127.0.0.1:5180";
const BACKEND_URL = "http://127.0.0.1:8000";

// 本地优先用后端 venv 的 python；CI 里走 PATH 上的 python
const venvPython = path.join(backendDir, ".venv", "Scripts", "python.exe");
const python = process.env.E2E_PYTHON || (fs.existsSync(venvPython) ? venvPython : "python");

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: FRONTEND_URL,
    locale: "zh-CN",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      // 先重建 e2e 临时库再启动后端；E2E 环境不配置真实 LLM 密钥，不触网
      command: `"${python}" scripts/e2e_seed.py && "${python}" -m uvicorn app.main:app --host 127.0.0.1 --port 8000`,
      cwd: backendDir,
      url: `${BACKEND_URL}/api/health`,
      reuseExistingServer: false,
      timeout: 90_000,
      env: {
        DATABASE_URL: "sqlite:///.e2e/e2e.db",
        UPLOAD_DIR: ".e2e/uploads",
        SECRET_KEY: "e2e-secret-key",
        CHAT_API_KEY: "e2e-fake-key",
        EMBEDDING_API_KEY: "e2e-fake-key",
        CHAT_BASE_URL: "http://127.0.0.1:9/v1",
        EMBEDDING_BASE_URL: "http://127.0.0.1:9/v1",
      },
    },
    {
      command: "npm run dev",
      cwd: frontendDir,
      url: FRONTEND_URL,
      reuseExistingServer: false,
      timeout: 90_000,
    },
  ],
});
