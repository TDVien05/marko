import { expect, test, type Browser, type BrowserContext } from "@playwright/test"
import { apiFor, createProject, createThreadApi, docVersionId, inviteApi, uploadApi } from "./support/api"
import { BASE_URL, readState, recordProject, storagePath } from "./support/env"
import { threadWith } from "./support/ui"

// Tài khoản (AUTH-6, AUTH-7, B08): D nhận lời mời, comment, đổi tên, tự xoá tài khoản.
const QUOTE = "Đoạn văn này sẽ được góp ý trong bài kiểm thử E2E."
const D_COMMENT = "Comment của D trước khi xoá tài khoản"
const NEW_NAME = "Dũng Đã Đổi Tên"

let projectId = ""
let projectName = ""
let docId = ""
let versionId = ""
let dEmail = ""
const contexts: BrowserContext[] = []

async function ctxFor(browser: Browser, who: "a" | "d"): Promise<BrowserContext> {
  const ctx = await browser.newContext({ baseURL: BASE_URL, storageState: storagePath(who) })
  contexts.push(ctx)
  return ctx
}

test.describe.serial("tài khoản của D", () => {
  test.beforeAll(async () => {
    const a = await apiFor("a")
    projectName = `E2E tài khoản ${Date.now().toString(36)}`
    const project = await createProject(a, projectName)
    projectId = project.id
    recordProject(projectId, projectName)
    docId = (await uploadApi(a, `/api/projects/${projectId}/documents`, "sample.md", "sample.md")).document!.id
    versionId = await docVersionId(a, docId)
    dEmail = readState().users.d.email
    await inviteApi(a, projectId, dEmail)
    await a.dispose()
  })

  test.afterAll(async () => {
    for (const ctx of contexts) await ctx.close()
  })

  test("D thấy lời mời, tham gia, comment, đổi tên, rồi xoá tài khoản; A thấy 'Người dùng đã xoá'", async ({ browser }) => {
    const dCtx = await ctxFor(browser, "d")
    const dPage = await dCtx.newPage()

    // Lời mời hiện trên trang project, kể cả khi chưa có project nào.
    await dPage.goto("/")
    const invites = dPage.locator("section", { has: dPage.getByRole("heading", { name: "Lời mời vào project" }) })
    await expect(invites.getByText(projectName, { exact: true })).toBeVisible({ timeout: 15_000 })
    await invites.getByRole("button", { name: "Tham gia" }).click()
    await dPage.waitForURL(new RegExp(`/p/${projectId}`))

    // D comment qua API (dựng comment bằng chuột đã được test ở luồng chính), rồi đổi tên trong trang Tài khoản.
    const d = await apiFor("d")
    await createThreadApi(d, docId, versionId, QUOTE, D_COMMENT)
    await d.dispose()

    await dPage.goto("/account")
    await expect(dPage.getByRole("heading", { name: "Tài khoản", exact: true })).toBeVisible()
    const nameInput = dPage.getByLabel("Tên hiển thị", { exact: true })
    await nameInput.fill(NEW_NAME)
    await dPage.getByRole("button", { name: "Lưu tên" }).click()
    await expect(dPage.getByRole("button", { name: `Tài khoản của ${NEW_NAME}` })).toBeVisible()

    // Xoá: dialog chỉ bật nút khi gõ đúng email, rồi về trang chủ đã đăng xuất.
    await dPage.getByRole("button", { name: "Xoá tài khoản" }).click()
    const dialog = dPage.getByRole("alertdialog")
    await expect(dialog.getByText("Xoá tài khoản của bạn?")).toBeVisible()
    const confirm = dialog.getByRole("button", { name: "Xoá vĩnh viễn" })
    await expect(confirm).toBeDisabled()
    await dialog.getByLabel("Gõ lại email của bạn để xác nhận").fill(dEmail)
    await expect(confirm).toBeEnabled()
    await confirm.click()
    await dPage.waitForURL((u) => u.pathname === "/", { timeout: 15_000 })
    await expect(dPage.getByRole("banner").getByRole("link", { name: "Đăng nhập", exact: true })).toBeVisible()
    // Cookie phiên đã bị xoá: vào trang cần đăng nhập thì bị đưa tới đăng nhập.
    await dPage.goto("/account")
    await dPage.waitForURL((u) => u.pathname === "/login", { timeout: 15_000 })
    await expect(dPage.getByLabel("Email", { exact: true })).toBeVisible()

    // A vẫn thấy comment của D, tác giả hiện là "Người dùng đã xoá".
    const aCtx = await ctxFor(browser, "a")
    const aPage = await aCtx.newPage()
    await aPage.goto(`/p/${projectId}/d/${docId}`)
    const comment = threadWith(aPage, D_COMMENT)
    await expect(comment).toBeVisible({ timeout: 15_000 })
    await expect(comment).toContainText("Người dùng đã xoá")
  })
})
