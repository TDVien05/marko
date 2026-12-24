import { defineConfig } from "@playwright/test"

// Một worker, không song song: mỗi lần chạy chỉ đăng nhập 3 người (giới hạn 5 link/giờ mỗi email, 30/giờ mỗi IP).
// Setup đăng nhập một lần, các spec dùng storageState. Teardown xoá project đã tạo.
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:5173"

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 150_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL,
    browserName: "chromium",
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    {
      name: "chromium",
      testIgnore: [/auth\.setup\.ts/, /teardown\.ts/],
      dependencies: ["setup"],
    },
    { name: "teardown", testMatch: /teardown\.ts/, dependencies: ["chromium"] },
  ],
  // Khi không trỏ tới bản đã build (E2E_BASE_URL) thì tự chạy dev server.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: "npm run dev", url: baseURL, reuseExistingServer: true, timeout: 120_000 },
})
