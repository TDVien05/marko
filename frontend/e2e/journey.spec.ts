import { readFileSync } from "node:fs"
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test"
import { apiFor, threadsOf } from "./support/api"
import { BASE_URL, ORIGIN, fixture, readState, recordProject, storagePath, type Who } from "./support/env"
import { countMailsContaining, waitForLink } from "./support/mail"
import { readHighlightTexts, selectWholeElement, threadWith, waitReaderReady } from "./support/ui"

// Luồng chính (SPEC mục 12, các mục 1 đến 4 và 7). Chạy tuần tự, các test sau dựa vào trạng thái của test trước.
const QUOTE = "Đoạn văn này sẽ được góp ý trong bài kiểm thử E2E."
const QUOTE_EDITED = "Đoạn văn này sẽ được góp ý ngoài bài kiểm thử E2E." // đổi một chữ ở đoạn đang có thread
const MARKER = "xem giúp đoạn này nhé"
const REPLY = "đã nhận, sẽ sửa"
const INNER = "Đoạn nằm trong khung cuộn để kiểm tra việc tìm thread."
const MD_TITLE = "Tài liệu mẫu E2E"
const HTML_TITLE = "Trang HTML mẫu E2E"
const doc = (page: Page) => page.frameLocator("#doc-frame")

let projectId = ""
let mdId = ""
let htmlId = ""
const contexts: BrowserContext[] = []

async function ctxFor(browser: Browser, who: Who): Promise<BrowserContext> {
  const ctx = await browser.newContext({ baseURL: BASE_URL, storageState: storagePath(who) })
  contexts.push(ctx)
  return ctx
}

async function uploadNewVersion(page: Page, docTitle: string, file: string | { name: string; mimeType: string; buffer: Buffer }) {
  await page.getByRole("button", { name: `Hành động cho ${docTitle}` }).click()
  await page.getByRole("menuitem", { name: "Upload version mới" }).click()
  const dialog = page.getByRole("dialog", { name: "Upload version mới" })
  await dialog.getByLabel("File", { exact: true }).setInputFiles(file)
  await dialog.getByRole("button", { name: "Upload", exact: true }).click()
  // Có lưu ý (ví dụ ảnh tương đối) thì dialog giữ lại với nút Đóng. Không có thì tự đóng.
  const close = dialog.getByRole("button", { name: "Đóng", exact: true })
  await expect.poll(async () => {
    if (await close.isVisible()) return "warned"
    return (await dialog.count()) === 0 ? "closed" : "pending"
  }, { timeout: 20_000 }).not.toBe("pending")
  if (await close.isVisible()) await close.click()
  await expect(dialog).toBeHidden()
}

async function threadIdOf(page: Page, marker: string): Promise<string> {
  const id = await threadWith(page, marker).getAttribute("id")
  if (!id) throw new Error("Không thấy thread có nội dung đã gửi")
  return id.replace(/^thread-/, "")
}

test.describe("luồng chính", () => {
  test.afterAll(async () => {
    for (const ctx of contexts) await ctx.close()
  })

  test("A tạo project và tải lên sample.md, sample.html", async ({ browser }) => {
    const { runId } = readState()
    const ctx = await ctxFor(browser, "a")
    const page = await ctx.newPage()
    await page.goto("/")
    await page.getByRole("button", { name: "Tạo project" }).first().click()
    const projectName = `E2E luồng chính ${runId}`
    const dialog = page.getByRole("dialog")
    await dialog.getByLabel("Tên project").fill(projectName)
    await dialog.getByRole("button", { name: "Tạo project", exact: true }).click()
    await page.waitForURL(/\/p\/[0-9a-f-]{36}$/)
    projectId = new URL(page.url()).pathname.split("/")[2]
    recordProject(projectId, projectName)

    await page.getByLabel("Chọn file tài liệu").setInputFiles([fixture("sample.md"), fixture("sample.html")])
    const mdLink = page.getByRole("link", { name: MD_TITLE })
    const htmlLink = page.getByRole("link", { name: HTML_TITLE })
    await expect(mdLink).toBeVisible({ timeout: 20_000 })
    await expect(htmlLink).toBeVisible()
    mdId = (await mdLink.getAttribute("href"))!.split("/d/")[1]
    htmlId = (await htmlLink.getAttribute("href"))!.split("/d/")[1]
    expect(mdId).toMatch(/^[0-9a-f-]{36}$/)
    expect(htmlId).toMatch(/^[0-9a-f-]{36}$/)
  })

  test("A mời B; C mở link của B thì không vào được; B tham gia", async ({ browser }) => {
    const s = readState()
    const pageA = await (await ctxFor(browser, "a")).newPage()
    await pageA.goto(`/p/${projectId}/members`)
    await pageA.getByLabel("Email", { exact: true }).fill(s.users.b.email)
    await pageA.getByRole("button", { name: "Gửi lời mời" }).click()
    await expect(pageA.getByText(s.users.b.email).first()).toBeVisible()

    const token = await waitForLink(s.users.b.email, `E2E luồng chính ${s.runId}`, /\/invite\/([A-Za-z0-9_-]+)/)

    // C mở link của B: thấy "Sai tài khoản", không có nút tham gia.
    const pageC = await (await ctxFor(browser, "c")).newPage()
    await pageC.goto(`/invite/${token}`)
    await expect(pageC.getByText("Sai tài khoản")).toBeVisible()
    await expect(pageC.getByRole("button", { name: "Tham gia", exact: true })).toHaveCount(0)

    // Gọi API trực tiếp cũng bị chặn, và C không thấy project.
    const apiC = await apiFor("c")
    const accept = await apiC.post("/api/invitations/accept", { headers: { Origin: ORIGIN }, data: { token } })
    expect(accept.status()).toBe(403)
    expect(((await accept.json()) as { error: { code: string } }).error.code).toBe("EMAIL_MISMATCH")
    expect((await apiC.get(`/api/projects/${projectId}`)).status()).toBe(404)

    // B tham gia: lần thử của C không được làm mất lời mời của B.
    const pageB = await (await ctxFor(browser, "b")).newPage()
    await pageB.goto(`/invite/${token}`)
    await pageB.getByRole("button", { name: "Tham gia", exact: true }).click()
    await pageB.waitForURL(new RegExp(`/p/${projectId}$`))
    await expect(pageB.getByRole("link", { name: MD_TITLE })).toBeVisible()
    await expect(pageB.getByRole("link", { name: HTML_TITLE })).toBeVisible()
  })

  test("B bôi đen đoạn văn và comment có mention A; A thấy trong 15 giây, nhận đúng một mail; A trả lời, resolve, mở lại; B thấy trạng thái", async ({ browser }) => {
    const s = readState()
    const pageA = await (await ctxFor(browser, "a")).newPage()
    await pageA.goto(`/p/${projectId}/d/${mdId}`)
    await waitReaderReady(pageA, QUOTE)

    const pageB = await (await ctxFor(browser, "b")).newPage()
    await pageB.goto(`/p/${projectId}/d/${mdId}`)
    await waitReaderReady(pageB, QUOTE)

    // Bôi đen bằng chuột thật rồi bấm nút Comment nổi cạnh vùng chọn.
    await selectWholeElement(pageB, doc(pageB).locator("p", { hasText: QUOTE }))
    await pageB.getByRole("button", { name: "Comment", exact: true }).click()

    // Mention A bằng gợi ý @, chọn bằng chuột, rồi gõ nội dung.
    const composer = pageB.getByRole("combobox", { name: "Nội dung comment" })
    await composer.click()
    await composer.pressSequentially("@An")
    await pageB.getByRole("option", { name: /An Thử Nghiệm/ }).click()
    await composer.pressSequentially(MARKER)
    await pageB.getByRole("button", { name: "Gửi comment", exact: true }).click()
    await expect(threadWith(pageB, MARKER)).toBeVisible()
    const threadId = await threadIdOf(pageB, MARKER)

    // A (đã mở trang từ trước, không tải lại) thấy comment trong 15 giây, đúng đoạn đã bôi đen.
    // Tài liệu lúc mở chưa có thread nên cột đang ẩn; số trên nút tự tăng khi có comment mới.
    await pageA.getByRole("button", { name: "Thread (1)" }).click({ timeout: 15_000 })
    await expect(threadWith(pageA, MARKER)).toBeVisible({ timeout: 15_000 })
    await expect(threadWith(pageA, MARKER).getByText(QUOTE, { exact: true })).toBeVisible()

    // Mention được lưu đúng người. Mỗi comment chỉ tạo đúng một mail cho A.
    const apiA = await apiFor("a")
    const me = (await (await apiA.get("/api/auth/me")).json()) as { id: string }
    const t = (await threadsOf(apiA, mdId)).threads.find((x) => x.id === threadId)!
    expect(t.comments[0].mentions.map((m) => m.id)).toContain(me.id)
    await expect.poll(() => countMailsContaining(s.users.a.email, threadId), { timeout: 20_000 }).toBe(1)

    // A trả lời.
    const cardA = threadWith(pageA, MARKER)
    await cardA.getByRole("button", { name: "Trả lời", exact: true }).click()
    await cardA.getByRole("combobox", { name: "Trả lời" }).pressSequentially(REPLY)
    await cardA.getByRole("button", { name: "Trả lời", exact: true }).click()
    await expect(threadWith(pageB, REPLY)).toBeVisible({ timeout: 15_000 })

    // A resolve: B thấy thread rời danh sách đang mở và nằm ở tab đã resolve.
    await cardA.getByRole("button", { name: "Resolve", exact: true }).click()
    await expect(threadWith(pageB, MARKER)).toHaveCount(0, { timeout: 15_000 })
    await pageB.getByRole("tab", { name: /Đã resolve/ }).click()
    await expect(threadWith(pageB, MARKER)).toContainText("Đã resolve bởi")

    // A mở lại: B thấy thread quay về danh sách đang mở.
    await pageA.getByRole("tab", { name: /Đã resolve/ }).click()
    await threadWith(pageA, MARKER).getByRole("button", { name: "Mở lại", exact: true }).click()
    await expect(threadWith(pageA, MARKER)).toHaveCount(0)
    await pageA.getByRole("tab", { name: /Đang mở/ }).click()
    await expect(threadWith(pageA, MARKER)).toBeVisible()
    await pageB.getByRole("tab", { name: /Đang mở/ }).click()
    await expect(threadWith(pageB, MARKER)).toBeVisible({ timeout: 15_000 })
    await expect(threadWith(pageB, MARKER)).not.toContainText("Đã resolve bởi")

    // Sau resolve và mở lại vẫn chỉ một mail cho A.
    await expect.poll(() => countMailsContaining(s.users.a.email, threadId)).toBe(1)
  })

  test("A tải version 2 có đoạn mới ở đầu: thread của B vẫn đúng đoạn; version 3 xoá đoạn: thread thành orphan kèm trích dẫn", async ({ browser }) => {
    const pageA = await (await ctxFor(browser, "a")).newPage()
    await pageA.goto(`/p/${projectId}`)
    const pageB = await (await ctxFor(browser, "b")).newPage()
    await pageB.goto(`/p/${projectId}/d/${mdId}`)
    await waitReaderReady(pageB, QUOTE)

    // Version 2: B mở lại trang để đọc bản mới nhất (nút Tải lại được kiểm tra riêng ở test sau).
    await uploadNewVersion(pageA, MD_TITLE, fixture("sample-v2.md"))
    await pageB.goto(`/p/${projectId}/d/${mdId}`)
    const frameV2 = await waitReaderReady(pageB, "Đoạn mới được chèn ở đầu version 2")
    // Highlight vẫn nằm trên đúng đoạn cũ trong iframe, và thread không thành orphan.
    await expect.poll(() => readHighlightTexts(frameV2), { timeout: 15_000 }).toContain(QUOTE)
    await expect(pageB.getByRole("region", { name: /Đoạn gốc đã thay đổi/ })).toHaveCount(0)

    // Sửa một ký tự trong đoạn có thread rồi upload: thread vẫn tô đúng đoạn mới, không thành orphan.
    const edited = readFileSync(fixture("sample-v2.md"), "utf8").replace(QUOTE, QUOTE_EDITED)
    await uploadNewVersion(pageA, MD_TITLE, { name: "sample-v2.md", mimeType: "text/markdown", buffer: Buffer.from(edited) })
    await pageB.goto(`/p/${projectId}/d/${mdId}`)
    const frameEdited = await waitReaderReady(pageB, "Đoạn mới được chèn ở đầu version 2")
    await expect.poll(() => readHighlightTexts(frameEdited), { timeout: 15_000 }).toContain(QUOTE_EDITED)
    await expect(pageB.getByRole("region", { name: /Đoạn gốc đã thay đổi/ })).toHaveCount(0)

    // Version 4: đoạn có thread bị xoá, thread thành orphan và vẫn hiện trích dẫn gốc.
    await uploadNewVersion(pageA, MD_TITLE, fixture("sample-v3.md"))
    await pageB.goto(`/p/${projectId}/d/${mdId}`)
    await waitReaderReady(pageB, "Cú pháp cơ bản")
    const orphans = pageB.getByRole("region", { name: /Đoạn gốc đã thay đổi/ })
    await expect(orphans).toBeVisible({ timeout: 15_000 })
    await expect(orphans).toContainText(QUOTE)
  })

  test("nút Tải lại khi có version mới chuyển người đọc sang version mới nhất", async ({ browser }) => {
    const pageA = await (await ctxFor(browser, "a")).newPage()
    await pageA.goto(`/p/${projectId}`)
    const pageB = await (await ctxFor(browser, "b")).newPage()
    await pageB.goto(`/p/${projectId}/d/${mdId}`)
    await waitReaderReady(pageB, "Cú pháp cơ bản")
    const before = await pageB.getByRole("combobox", { name: "Chọn version" }).textContent()

    await uploadNewVersion(pageA, MD_TITLE, fixture("sample.md"))
    await expect(pageB.getByText("Có version mới")).toBeVisible({ timeout: 15_000 })
    await pageB.getByRole("button", { name: "Tải lại", exact: true }).click()
    // Sau khi tải lại, người đọc phải thấy version mới nhất và không còn thông báo có version mới.
    await expect(pageB.getByText("Có version mới")).toHaveCount(0, { timeout: 15_000 })
    const after = await pageB.getByRole("combobox", { name: "Chọn version" }).textContent()
    expect(after).not.toBe(before)
    expect(after).toContain("Version 5") // sau bước sửa ký tự và sample-v3 thì sample.md là version 5
  })

  test("?thread= mở đúng thread và cuộn tới đoạn trong khung cuộn của file HTML", async ({ browser }) => {
    const ctxA = await ctxFor(browser, "a")
    const page = await ctxA.newPage()
    await page.goto(`/p/${projectId}/d/${htmlId}`)
    await waitReaderReady(page, "Đoạn đầu trong khung cuộn.")
    await selectWholeElement(page, doc(page).locator("p", { hasText: INNER }))
    await page.getByRole("button", { name: "Comment", exact: true }).click()
    await page.getByRole("combobox", { name: "Nội dung comment" }).pressSequentially("kiểm tra khung cuộn")
    await page.getByRole("button", { name: "Gửi comment", exact: true }).click()
    await expect(threadWith(page, "kiểm tra khung cuộn")).toBeVisible()
    const threadId = await threadIdOf(page, "kiểm tra khung cuộn")

    // Không có ?thread: đoạn nằm dưới đáy khung cuộn, chưa nhìn thấy (điều kiện để test có ý nghĩa).
    const fresh = await ctxA.newPage()
    await fresh.goto(`/p/${projectId}/d/${htmlId}`)
    await waitReaderReady(fresh, "Đoạn đầu trong khung cuộn.")
    await expect(doc(fresh).locator("p", { hasText: INNER })).not.toBeInViewport()

    // Có ?thread: thread được chọn và đoạn trong khung cuộn được cuộn tới.
    await fresh.goto(`/p/${projectId}/d/${htmlId}?thread=${threadId}`)
    await waitReaderReady(fresh, "Đoạn đầu trong khung cuộn.")
    await expect(doc(fresh).locator("p", { hasText: INNER })).toBeInViewport({ timeout: 15_000 })
    await expect(threadWith(fresh, "kiểm tra khung cuộn")).toHaveAttribute("aria-current", "true")
  })
})
