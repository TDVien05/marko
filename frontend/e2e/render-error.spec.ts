import { expect, test, type Browser, type BrowserContext } from "@playwright/test"
import { apiFor, createProject, uploadApi } from "./support/api"
import { BASE_URL, recordProject, storagePath } from "./support/env"

// Tài liệu quá phức tạp: /render trả 400 có message, trang đọc phải hiện đúng message đó (B34, frontend).
const MESSAGE = "Tài liệu quá phức tạp nên Marko không hiển thị được, ví dụ bảng quá nhiều cột hoặc quá nhiều ký hiệu định dạng chưa đóng. Hãy chia nhỏ hoặc sửa file."
const rnd = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

let projectId = ""

test.beforeAll(async () => {
  const api = await apiFor("a")
  const name = `E2E render lỗi ${rnd()}`
  projectId = (await createProject(api, name)).id
  recordProject(projectId, name)
})

async function ctxAsA(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ baseURL: BASE_URL, storageState: storagePath("a") })
}

test("render trả 400 DOCUMENT_TOO_COMPLEX: trang đọc hiện đúng message trong 5 giây", async ({ browser }) => {
  const api = await apiFor("a")
  const docId = (await uploadApi(api, `/api/projects/${projectId}/documents`, `nặng-${rnd()}.md`, "sample.md")).document!.id

  const ctx = await ctxAsA(browser)
  try {
    const page = await ctx.newPage()
    await page.route("**/api/versions/*/render", (route) =>
      route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: "DOCUMENT_TOO_COMPLEX", message: MESSAGE } }),
      }),
    )
    await page.goto(`/p/${projectId}/d/${docId}`)
    await expect(page.getByRole("alert").getByText(MESSAGE, { exact: true })).toBeVisible({ timeout: 5_000 })
  } finally {
    await ctx.close()
  }
})
