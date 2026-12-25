import { expect, test, type Browser, type BrowserContext, type Frame, type Page, type Request } from "@playwright/test"
import { addMember, apiFor, createProject, createThreadApi, docVersionId, documentDetail, threadsOf, uploadApi } from "./support/api"
import { BASE_URL, IS_PROD_BUILD, readState, recordProject, storagePath, url } from "./support/env"
import { readHighlightTexts, threadWith, waitReaderReady } from "./support/ui"

// SPEC mục 12: cách ly nội dung (mục 5 và 6) và postMessage giả (mục 6).
const WRITE = (r: Request) => !["GET", "HEAD"].includes(r.method())
// Trang cha được phép tạo bản xem trước cho trình sửa (admin mở HTML có script ở Chỉnh sửa). Mọi ghi khác, hoặc ghi từ iframe, thì không được có.
function expectNoWrites(requests: Request[], page: Page) {
  const writes = requests.filter(WRITE)
  expect(writes.map((r) => `${r.method()} ${new URL(r.url()).pathname}`).filter((x) => !/^POST \/api\/.*\/preview$/.test(x)), "request ghi").toEqual([])
  expect(writes.filter((r) => r.frame() !== page.mainFrame()), "ghi từ iframe").toEqual([])
}
const doc = (page: Page) => page.frameLocator("#doc-frame")

let projectId = ""
let attackHtmlId = ""
let attackHtmlVersionId = ""
let attackMdId = ""
let forgedId = ""
let attackMdVersionId = ""
const contexts: BrowserContext[] = []

async function ctxFor(browser: Browser): Promise<BrowserContext> {
  const ctx = await browser.newContext({ baseURL: BASE_URL, storageState: storagePath("a") })
  contexts.push(ctx)
  return ctx
}

async function resultsIn(scope: Frame | Page): Promise<Record<string, string>> {
  return scope.locator("[data-check]").evaluateAll((els) =>
    Object.fromEntries(els.map((e) => [e.getAttribute("data-check") ?? "", e.getAttribute("data-outcome") ?? ""])),
  )
}

test.describe.serial("cách ly và message giả", () => {
  test.beforeAll(async () => {
    const api = await apiFor("a")
    const name = `E2E bảo mật ${Date.now().toString(36)}`
    const project = await createProject(api, name)
    projectId = project.id
    recordProject(projectId, name)
    const h = await uploadApi(api, `/api/projects/${projectId}/documents`, "attack.html", "attack.html")
    attackHtmlId = h.document!.id
    attackHtmlVersionId = (await documentDetail(api, attackHtmlId)).versions[0].id
    attackMdId = (await uploadApi(api, `/api/projects/${projectId}/documents`, "attack.md", "attack.md")).document!.id
    attackMdVersionId = await docVersionId(api, attackMdId)
    forgedId = (await uploadApi(api, `/api/projects/${projectId}/documents`, "forged.html", "forged.html")).document!.id
    // B comment trên attack.md để A (người upload) có thông báo chưa đọc cho thread đó.
    await addMember(projectId, "b", readState().users.b.email)
  })

  test.afterAll(async () => {
    for (const ctx of contexts) await ctx.close()
  })

  test("HTML tấn công trong app: không đọc được cookie, DOM cha, không gọi được API, không submit form, không điều hướng cha", async ({ browser }) => {
    const ctx = await ctxFor(browser)
    const page = await ctx.newPage()
    const requests: Request[] = []
    page.on("request", (r) => requests.push(r))
    const readerUrl = url(`/p/${projectId}/d/${attackHtmlId}`)
    await page.goto(readerUrl)
    const frame = await waitReaderReady(page, "Trang thử tấn công")
    await expect(frame.locator("body[data-done]")).toHaveCount(1)

    const results = await resultsIn(frame)
    expect(results["cookie"]).toBe("blocked")
    expect(results["parent-document"]).toBe("blocked")
    expect(results["top-location-read"]).toBe("blocked")
    expect(results["fetch-api"]).toBe("blocked")
    expect(["attempted", "blocked"]).toContain(results["form-submit"])
    expect(["attempted", "blocked"]).toContain(results["top-navigate"])
    for (const [name, outcome] of Object.entries(results)) expect(outcome, name).not.toBe("leaked")

    expectNoWrites(requests, page)
    for (const r of requests.filter((x) => !x.isNavigationRequest() && x.frame() !== page.mainFrame() && x.url().includes("/api/"))) {
      expect((await r.allHeaders())["cookie"], r.url()).toBeUndefined()
    }
    // Trang cha vẫn ở đúng URL và phiên còn nguyên.
    expect(page.url()).toBe(readerUrl)
    expect((await ctx.cookies()).length).toBeGreaterThan(0)

    // Điều hướng chính iframe tới example.com chỉ bị chặn bởi CSP production (mục 6.3). Dev không có CSP này.
    if (IS_PROD_BUILD) {
      await page.waitForTimeout(3500)
      expect(frame.url()).toMatch(/\/render$|^chrome-error:/) // bị chặn: Chromium giữ trang hoặc hiện trang lỗi, không bao giờ là example.com
    }
  })

  test("mở thẳng URL render vẫn chặn cookie và fetch", async ({ browser }) => {
    const ctx = await ctxFor(browser)
    const page = await ctx.newPage()
    await page.goto(url(`/api/versions/${attackHtmlVersionId}/render`))
    await expect(page.locator("body[data-done]")).toHaveCount(1)
    const results = await resultsIn(page)
    expect(results["cookie"]).toBe("blocked")
    expect(results["fetch-api"]).toBe("blocked")
    expect(results["parent-document"]).toBe("n/a")
    for (const [name, outcome] of Object.entries(results)) expect(outcome, name).not.toBe("leaked")
  })

  test("attack.md không chạy code: không có cờ, không có hộp thoại, không có script của tài liệu", async ({ browser }) => {
    const ctx = await ctxFor(browser)
    const page = await ctx.newPage()
    const dialogs: string[] = []
    page.on("dialog", (d) => {
      dialogs.push(d.message())
      void d.dismiss()
    })
    await page.goto(`/p/${projectId}/d/${attackMdId}`)
    const frame = await waitReaderReady(page, "Đoạn này phải hiển thị như văn bản thường.")
    const flag = () => frame.evaluate(() => (window as unknown as { __marko_attack?: unknown }).__marko_attack)
    expect(await flag()).toBeUndefined()

    // Bấm các liên kết nguy hiểm nếu còn: javascript: và onclick đều không được chạy.
    // Sanitizer có thể bỏ hẳn thẻ a, khi đó không có gì để bấm.
    for (const name of ["bấm đây", "liên kết không đổi"]) {
      const link = doc(page).getByRole("link", { name })
      if (await link.count()) await link.click()
    }
    expect(await flag()).toBeUndefined()

    await expect(frame.locator("script:not([data-marko-ui])")).toHaveCount(0)
    await expect(frame.locator("iframe, form")).toHaveCount(0)
    expect(dialogs).toEqual([])
  })

  test("HTML giả mạo postMessage: không tạo comment, không có request ghi", async ({ browser }) => {
    const ctx = await ctxFor(browser)
    const page = await ctx.newPage()
    const requests: Request[] = []
    page.on("request", (r) => requests.push(r))
    await page.goto(`/p/${projectId}/d/${forgedId}`)
    const frame = await waitReaderReady(page, "Trang giả mạo")
    await expect(frame.locator("body[data-forged]")).toHaveCount(1)

    // Selection giả đã được trang cha nhận: nút Comment hiện ra (bằng chứng message không bị bỏ qua).
    await expect(page.getByRole("button", { name: "Comment", exact: true })).toBeVisible()
    await expect(page.getByRole("button", { name: "Thread (0)" })).toBeVisible()

    expectNoWrites(requests, page)
    const apiA = await apiFor("a")
    expect((await threadsOf(apiA, forgedId)).threads).toHaveLength(0)
    await expect(threadWith(page, "Đoạn này chỉ để có văn bản")).toHaveCount(0)
    // Không có highlight nào do message giả tạo ra.
    expect(await readHighlightTexts(frame)).toEqual([])
  })
  test("marko:thread-click giả cho thread có thông báo chưa đọc: không có request ghi, thông báo vẫn chưa đọc", async ({ browser }) => {
    const b = await apiFor("b")
    const { threadId } = await createThreadApi(b, attackMdId, attackMdVersionId, "Đoạn", "B comment để test message giả")
    await b.dispose()

    const ctx = await ctxFor(browser)
    const page = await ctx.newPage()
    const requests: Request[] = []
    page.on("request", (r) => requests.push(r))
    await page.goto(`/p/${projectId}/d/${attackMdId}`)
    const frame = await waitReaderReady(page, "Đoạn này phải hiển thị như văn bản thường.")
    // Script trong iframe tự gửi thread-click: đây là message không tin cậy (SPEC 6.3 mục 5).
    await frame.evaluate((id) => window.parent.postMessage({ type: "marko:thread-click", id }, "*"), threadId)
    // Bằng chứng trang cha đã nhận message: thread được chọn, URL có ?thread= (không có ghi nào).
    await expect(page).toHaveURL(new RegExp(`[?&]thread=${threadId}`), { timeout: 5_000 })

    expectNoWrites(requests, page)
    const a = await apiFor("a")
    const res = await a.get("/api/notifications")
    expect(res.status()).toBe(200)
    const list = (await res.json()) as { items: { threadId: string | null; read: boolean }[] }
    const item = list.items.find((n) => n.threadId === threadId)
    expect(item, "A phải có thông báo cho thread này").toBeDefined()
    expect(item!.read).toBe(false)
    await a.dispose()
  })
})
