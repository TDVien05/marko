import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test"
import { addMember, apiFor, createProject, createThreadApi, documentDetail, uploadApi } from "./support/api"
import { BASE_URL, readState, recordProject, storagePath } from "./support/env"
import { expectNoHorizontalScroll, threadWith, waitReaderReady } from "./support/ui"

// Chuông thông báo (NOTI-1..6): số chưa đọc, bấm tới đúng thread, bấm lại vẫn mở, version mới.
const QUOTE = "Đoạn văn này sẽ được góp ý trong bài kiểm thử E2E."
const bell = (page: Page) => page.getByRole("button", { name: /^Thông báo/ })

let projectId = ""
let docId = ""
let versionId = ""
let unreadBefore = 0 // số chưa đọc của A trước khi B comment, gồm cả thông báo của project khác
const bThreads: { threadId: string; body: string }[] = []
const contexts: BrowserContext[] = []

async function ctxFor(browser: Browser, who: "a" | "b"): Promise<BrowserContext> {
  const ctx = await browser.newContext({ baseURL: BASE_URL, storageState: storagePath(who) })
  contexts.push(ctx)
  return ctx
}

async function unreadOf(api: APIRequestContext): Promise<number> {
  const res = await api.get("/api/notifications")
  expect(res.status()).toBe(200)
  return ((await res.json()) as { unread: number }).unread
}

test.describe.serial("chuông thông báo", () => {
  test.beforeAll(async () => {
    const a = await apiFor("a")
    const name = `E2E thông báo ${Date.now().toString(36)}`
    const project = await createProject(a, name)
    projectId = project.id
    recordProject(projectId, name)
    docId = (await uploadApi(a, `/api/projects/${projectId}/documents`, "sample.md", "sample.md")).document!.id
    versionId = (await documentDetail(a, docId)).versions[0].id
    unreadBefore = await unreadOf(a)

    const s = readState()
    await addMember(projectId, "b", s.users.b.email)
    const b = await apiFor("b")
    for (let i = 1; i <= 3; i++) {
      const body = `Comment số ${i} của B`
      const { threadId } = await createThreadApi(b, docId, versionId, QUOTE, body)
      bThreads.push({ threadId, body })
    }
    await b.dispose()
    await a.dispose()
  })

  test.afterAll(async () => {
    for (const ctx of contexts) await ctx.close()
  })

  test("B comment 3 lần: chuông của A tăng, bấm vào đúng thread, số giảm", async ({ browser }) => {
    const ctx = await ctxFor(browser, "a")
    const page = await ctx.newPage()
    await page.goto(`/p/${projectId}/d/${docId}`)
    await waitReaderReady(page, QUOTE)

    // Trang vừa tải nên số chưa đọc đã gồm ba thông báo của B.
    await expect(page.getByRole("button", { name: `Thông báo, ${unreadBefore + 3} chưa đọc` })).toBeVisible({ timeout: 10_000 })

    await bell(page).click()
    const target = bThreads[1]
    await page.getByRole("link", { name: new RegExp(target.body) }).click()
    await expect(page).toHaveURL(new RegExp(`thread=${target.threadId}`))
    await expect(threadWith(page, target.body)).toBeVisible()
    // Mở qua chuông đánh dấu đã đọc: số chưa đọc giảm đúng một.
    await expect(page.getByRole("button", { name: `Thông báo, ${unreadBefore + 2} chưa đọc` })).toBeVisible({ timeout: 10_000 })
  })

  test("bấm lại đúng thread đang mở từ chuông vẫn mở lại, kể cả ở 375px khi đã đóng khung thread", async ({ browser }) => {
    const ctx = await browser.newContext({
      baseURL: BASE_URL,
      storageState: storagePath("a"),
      viewport: { width: 375, height: 812 },
    })
    contexts.push(ctx)
    const page = await ctx.newPage()
    const target = bThreads[0]
    await page.goto(`/p/${projectId}/d/${docId}?thread=${target.threadId}`)
    await waitReaderReady(page, QUOTE)
    await expect(threadWith(page, target.body)).toBeVisible()

    // Đóng khung thread (sheet trên điện thoại): nội dung thread không còn hiện.
    await page.keyboard.press("Escape")
    await expect(threadWith(page, target.body)).toBeHidden()

    // Bấm lại đúng thread đó từ chuông: URL không đổi, phải mở lại khung thread.
    await bell(page).click()
    await page.getByRole("link", { name: new RegExp(target.body) }).click()
    await expect(page).toHaveURL(new RegExp(`thread=${target.threadId}`))
    await expect(threadWith(page, target.body)).toBeVisible()
    await expectNoHorizontalScroll(page)
  })

  test("A upload version mới: B có thông báo, và bấm vào mở đúng version 2 khi đang đọc version 1", async ({ browser }) => {
    // B đang đọc version 1 (ghim theo URL), A upload version 2 sau đó. Trang của B giữ chi tiết tài liệu cũ
    // (chỉ có version 1) tới khi bấm thông báo: bấm phải làm mới dữ liệu rồi mới mở version 2.
    const ctxB = await ctxFor(browser, "b")
    const pageB = await ctxB.newPage()
    const docPath = (u: URL) => u.pathname === `/api/documents/${docId}`
    let docFetches = 0
    pageB.on("request", (r) => { if (r.method() === "GET" && docPath(new URL(r.url()))) docFetches++ })
    await pageB.goto(`/p/${projectId}/d/${docId}?v=1`)
    await waitReaderReady(pageB, QUOTE)
    const staleDoc = await (await ctxB.request.get(`/api/documents/${docId}`)).text()
    expect((JSON.parse(staleDoc) as { versions: unknown[] }).versions).toHaveLength(1)

    const a = await apiFor("a")
    const up = await uploadApi(a, `/api/documents/${docId}/versions`, "sample.md", "sample-v2.md")
    await a.dispose()
    expect(up.version?.number).toBe(2)

    await pageB.route(docPath, (route) => route.fulfill({ status: 200, contentType: "application/json", body: staleDoc }))

    // Chuông của B cập nhật theo lần poll 30 giây. Khớp theo href để không lẫn với thông báo của project khác.
    await bell(pageB).click()
    const item = pageB.locator(`a[href="/p/${projectId}/d/${docId}?v=2"]`)
    await expect(item).toBeVisible({ timeout: 45_000 })
    await pageB.unroute(docPath)
    const fetchesBeforeClick = docFetches
    await item.click()

    await expect(pageB).toHaveURL(/[?&]v=2/)
    await expect(pageB.getByText("Không có version 2")).toHaveCount(0)
    await waitReaderReady(pageB, "Đoạn mới được chèn ở đầu version 2")
    await expect(pageB.getByRole("combobox", { name: "Chọn version" })).toHaveText(/Version 2/)
    // Bấm thông báo phải tải lại chi tiết tài liệu.
    expect(docFetches, "bấm thông báo không tải lại chi tiết tài liệu").toBeGreaterThan(fetchesBeforeClick)
  })
})
