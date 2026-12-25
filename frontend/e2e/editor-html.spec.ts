import { randomUUID } from "node:crypto"
import { mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test, type APIRequestContext, type Frame, type Page } from "@playwright/test"
import { addMember, apiFor, createProject, deleteProject, docVersionId, documentDetail, uploadApi } from "./support/api"
import { BASE_URL, ORIGIN, SCREENS_DIR, fixture, readState, storagePath } from "./support/env"
import { expectNoHorizontalScroll, readHighlightTexts, waitReaderReady } from "./support/ui"

// Sửa HTML tại chỗ (docs/EDITOR.md mục 6). Admin là c, member là b.
const SOURCE = readFileSync(fixture("edit.html"), "utf8")
const P = "<p>Đoạn cuối.</p>" // khối chữ được sửa trong hầu hết test
const QUOTE = "Đoạn mở đầu có đậm, nghiêng và emoji 🎉." // đứng trước script làm đổi chữ, nên offset ở trang đọc và trình sửa khớp

let api: APIRequestContext
let projectId = ""
let name = ""

test.use({ storageState: storagePath("c") })

test.beforeAll(async () => {
  api = await apiFor("c")
  name = `E2E trình sửa HTML ${Date.now().toString(36)}`
  projectId = (await createProject(api, name)).id
  await addMember(projectId, "b", readState().users.b.email, "c")
})

test.afterAll(() => deleteProject(api, projectId, name))

let count = 0
const upload = async (fixtureName = "edit.html") =>
  (await uploadApi(api, `/api/projects/${projectId}/documents`, `html-${++count}.html`, fixtureName)).document!.id
const readerUrl = (id: string) => `/p/${projectId}/d/${id}`
const saveButton = (page: Page) => page.getByRole("button", { name: "Lưu", exact: true })
const frameOf = (page: Page) => page.frameLocator("#doc-editor")
const block = (page: Page, text: string) => frameOf(page).locator("[data-marko-e]", { hasText: text }).first()
async function frameHandle(page: Page): Promise<Frame> {
  const handle = await page.locator("#doc-editor").elementHandle()
  const frame = await handle!.contentFrame()
  if (!frame) throw new Error("Không lấy được iframe trình sửa")
  return frame
}
// Admin trên desktop mở thẳng ở Chỉnh sửa; trình sửa là một phần của trang đọc.
async function openHtml(page: Page, id: string) {
  await page.goto(readerUrl(id))
  await expect(block(page, "Đoạn cuối.")).toHaveAttribute("contenteditable", "true")
}
async function openPreview(page: Page) {
  await page.getByRole("button", { name: /^Hành động cho (?!comment)/ }).click()
  await page.getByRole("menuitem", { name: "Xem trước bản chưa lưu" }).click()
}
/** Trang đọc báo không sửa trực tiếp được: tự về Xem kèm lý do, người dùng chọn Chỉnh sửa để xem mã nguồn. */
async function openSourceFromReason(page: Page, id: string, reason: string) {
  await page.goto(readerUrl(id))
  await expect(page.getByText(reason).first()).toBeVisible()
  await page.getByRole("button", { name: "Chế độ: Xem" }).click()
  await page.getByRole("menuitemradio", { name: "Chỉnh sửa" }).click()
}
async function typeAtEnd(page: Page, text: string, insert: string) {
  await block(page, text).click()
  await page.keyboard.press("End")
  await page.keyboard.type(insert)
}
/** Đếm các POST tới /versions (lưu version). */
function versionPosts(page: Page): string[] {
  const hits: string[] = []
  page.on("request", (r) => { if (r.method() === "POST" && new URL(r.url()).pathname.endsWith("/versions")) hits.push(r.url()) })
  return hits
}
const latest = async (id: string) => {
  const d = await documentDetail(api, id)
  return { number: d.latestVersion, text: await (await api.get(`/api/versions/${d.versions[0].id}/download`)).text() }
}
async function saveOther(id: string, content: string) {
  const res = await api.post(`/api/documents/${id}/versions`, { headers: { Origin: ORIGIN }, multipart: { file: { name: "a.html", mimeType: "text/html", buffer: Buffer.from(content) } } })
  expect(res.status(), await res.text()).toBe(201)
}
/** Vị trí và ngữ cảnh của đoạn `exact` trong chữ đã hiển thị, cùng cách viewer tính (collectText). */
function anchorIn(frame: Frame, exact: string) {
  return frame.evaluate((q) => {
    const root = document.querySelector("[data-marko-root]") ?? document.body
    const skip = new Set(["script", "style", "noscript", "template"])
    const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (n.nodeType === 3) return NodeFilter.FILTER_ACCEPT
        const el = n as Element
        return skip.has(el.localName) || el.hasAttribute("data-marko-ui") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP
      },
    })
    let text = ""
    for (let n = w.nextNode(); n; n = w.nextNode()) text += (n as Text).data
    const start = text.indexOf(q)
    if (start < 0) throw new Error("Không thấy đoạn cần đặt thread")
    return { start, prefix: text.slice(Math.max(0, start - 64), start), suffix: text.slice(start + q.length, start + q.length + 64) }
  }, exact)
}
async function threadApi(id: string, exact: string, at: { start: number; prefix: string; suffix: string }, body: string) {
  const res = await api.post(`/api/documents/${id}/threads`, {
    headers: { Origin: ORIGIN },
    data: {
      id: randomUUID(), commentId: randomUUID(), versionId: await docVersionId(api, id),
      anchor: { exact, prefix: at.prefix, suffix: at.suffix, start: at.start, end: at.start + exact.length },
      body, mentionIds: [],
    },
  })
  expect(res.status(), await res.text()).toBe(201)
}

test("sửa một đoạn: file tải về chỉ khác ở đoạn đó", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(String(e)))
  const id = await upload()
  expect((await latest(id)).text).toBe(SOURCE) // file gốc phải khớp file trên đĩa
  await openHtml(page, id)
  await typeAtEnd(page, "Đoạn cuối.", " Thêm.")
  await saveButton(page).click()
  await expect(page.getByText("Đã lưu version 2")).toBeVisible()
  const { number, text } = await latest(id)
  expect(number).toBe(2)
  expect(text).toBe(SOURCE.replace(P, "<p>Đoạn cuối. Thêm.</p>"))
  expect(errors).toEqual([])
})

test("không sửa thì không tạo version, kể cả gõ rồi Ctrl+Z", async ({ page }) => {
  const id = await upload()
  await openHtml(page, id)
  const posts = versionPosts(page)
  await expect(saveButton(page)).toBeDisabled()
  await block(page, "Đoạn cuối.").click()
  await page.keyboard.press("Control+s")
  await expect(page.getByText("Nội dung chưa đổi nên không tạo version mới.")).toBeVisible()
  await block(page, "Đoạn cuối.").click()
  await page.keyboard.type("x")
  await page.keyboard.press("Control+z")
  await expect(block(page, "Đoạn cuối.")).toHaveText("Đoạn cuối.")
  await expect(saveButton(page)).toBeDisabled()
  expect(posts).toEqual([])
  expect((await latest(id)).number).toBe(1)
})

test("Enter trong đoạn là <br>, trong pre là xuống dòng", async ({ page }) => {
  const id = await upload()
  await openHtml(page, id)
  await block(page, "Đoạn cuối.").click()
  await page.keyboard.press("End")
  await page.keyboard.press("Enter")
  await page.keyboard.type("dòng mới")
  await block(page, "dòng một").click()
  await page.keyboard.press("Control+End")
  await page.keyboard.press("Enter")
  await page.keyboard.type("dòng ba")
  await saveButton(page).click()
  await expect(page.getByText("Đã lưu version 2")).toBeVisible()
  expect((await latest(id)).text).toBe(
    SOURCE.replace(P, "<p>Đoạn cuối.<br>dòng mới</p>").replace("<pre>\ndòng một\ndòng hai</pre>", "<pre>\ndòng một\ndòng hai\ndòng ba</pre>"),
  )
})

// Dán dữ liệu HTML có nhiều dòng: chỉ lấy text/plain, rồi một Ctrl+Z phải trả lại đúng nội dung cũ.
async function pasteRich(page: Page, text: string, plain: string) {
  await block(page, text).evaluate((el: Element, t: string) => {
    const dt = new DataTransfer()
    dt.setData("text/html", "<h2>Dán</h2><p>chữ <b>đậm</b></p><script>window.__pasted = 1</script>")
    dt.setData("text/plain", t)
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }))
  }, plain)
}

test("dán nhiều dòng vào đoạn thành <br>, Ctrl+Z hoàn tác", async ({ page }) => {
  const id = await upload()
  await openHtml(page, id)
  await block(page, "Đoạn cuối.").click()
  await page.keyboard.press("End")
  await pasteRich(page, "Đoạn cuối.", "Dòng một\nDòng hai\nDòng ba")
  await expect(block(page, "Dòng ba")).toBeVisible()
  await page.keyboard.press("Control+z")
  await expect(block(page, "Đoạn cuối.")).toHaveText("Đoạn cuối.")
  await expect(saveButton(page)).toBeDisabled()
  expect((await latest(id)).number).toBe(1)
})

test("dán nhiều dòng vào pre thành \\n, Ctrl+Z hoàn tác", async ({ page }) => {
  const id = await upload()
  await openHtml(page, id)
  await block(page, "dòng một").click()
  await page.keyboard.press("Control+End")
  await pasteRich(page, "dòng hai", "\nDòng A\nDòng B")
  await expect(block(page, "Dòng B")).toBeVisible()
  await page.keyboard.press("Control+z")
  await expect(saveButton(page)).toBeDisabled()
  expect((await latest(id)).number).toBe(1)
  expect(await block(page, "dòng hai").evaluate((el) => (el as HTMLElement).innerText)).toBe("dòng một\ndòng hai")
})

test("Ctrl+B, Ctrl+I, Ctrl+K đặt link; nút đậm tắt trong h1", async ({ page }) => {
  const id = await upload()
  await openHtml(page, id)
  await block(page, "Báo cáo thử sửa").click()
  await expect(page.getByRole("button", { name: "Đậm" })).toBeDisabled()
  await page.keyboard.press("Control+b")
  await page.keyboard.press("Control+s")
  await expect(page.getByText("Nội dung chưa đổi nên không tạo version mới.")).toBeVisible()

  await block(page, "Đoạn cuối.").click()
  await page.keyboard.press("Home")
  await page.keyboard.press("Shift+End")
  await page.keyboard.press("Control+b")
  await page.keyboard.press("Control+i")
  await page.keyboard.press("Control+k")
  await page.getByLabel("Địa chỉ link").fill("https://example.com/dich")
  await page.getByRole("button", { name: "Thêm link" }).click()
  await saveButton(page).click()
  await expect(page.getByText("Đã lưu version 2")).toBeVisible()
  // Trình duyệt đặt link bên trong <b><i>; cả đậm, nghiêng và link đều có.
  expect((await latest(id)).text).toBe(SOURCE.replace(P, '<p><b><i><a href="https://example.com/dich">Đoạn cuối.</a></i></b></p>'))
})

test("Ctrl+S trong iframe không gửi POST; Enter sau đó mới lưu", async ({ page }) => {
  const id = await upload()
  await openHtml(page, id)
  const posts = versionPosts(page)
  await typeAtEnd(page, "Đoạn cuối.", " lưu tắt")
  await page.keyboard.press("Control+s")
  await expect(page.getByText("Bấm Enter để lưu version mới.")).toBeVisible()
  await page.waitForTimeout(500)
  expect(posts).toEqual([])
  expect((await latest(id)).number).toBe(1)
  await expect(saveButton(page)).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(page.getByText("Đã lưu version 2")).toBeVisible()
  expect(posts.length).toBe(1)
  expect((await latest(id)).text).toBe(SOURCE.replace(P, "<p>Đoạn cuối. lưu tắt</p>"))
})

test("link trong trình sửa không mở trang; iframe có sandbox đúng", async ({ page, context }) => {
  const id = await upload()
  await openHtml(page, id)
  await expect(page.locator("#doc-editor")).toHaveAttribute("sandbox", "allow-scripts allow-popups allow-popups-to-escape-sandbox")
  const url = page.url()
  const pages = context.pages().length
  await frameOf(page).getByRole("link", { name: "trang ngoài" }).click()
  await frameOf(page).getByRole("link", { name: "đường dây" }).click()
  await frameOf(page).getByRole("link", { name: "trang ngoài" }).click({ button: "middle" })
  await page.waitForTimeout(500)
  expect(page.url()).toBe(url)
  expect(context.pages().length).toBe(pages)
  expect((await frameHandle(page)).url()).toContain("/api/previews/")
  await expect(block(page, "Đoạn cuối.")).toBeVisible()
})

test("xem trước giữ chữ đang sửa, quay lại sửa vẫn còn", async ({ page }) => {
  const id = await upload()
  await openHtml(page, id)
  await typeAtEnd(page, "Đoạn cuối.", " xem thử")
  await openPreview(page)
  await expect(page.frameLocator('iframe[title="Bản xem trước"]').getByText("Đoạn cuối. xem thử")).toBeVisible()
  await expect(page.getByText("Đây là bản xem trước, chưa lưu.")).toBeVisible()
  await page.getByRole("button", { name: "Quay lại sửa" }).click()
  await expect(block(page, "Đoạn cuối. xem thử")).toBeVisible()
  expect((await latest(id)).number).toBe(1)
})

test("sửa mã nguồn rồi quay lại: phần khác giữ nguyên từng byte", async ({ page }) => {
  const id = await upload()
  await openHtml(page, id)
  await typeAtEnd(page, "Đoạn cuối.", " Một")
  await page.getByRole("button", { name: /^Hành động cho (?!comment)/ }).click()
  await page.getByRole("menuitem", { name: "Sửa mã nguồn" }).click()
  const source = page.getByRole("textbox", { name: "Mã nguồn HTML" })
  await expect(source).toHaveValue(SOURCE.replace(P, "<p>Đoạn cuối. Một</p>"))
  await source.fill((await source.inputValue()).replace("Đoạn cuối. Một", "Đoạn cuối. Hai"))
  await page.getByRole("button", { name: /^Hành động cho (?!comment)/ }).click()
  await page.getByRole("menuitem", { name: "Soạn thảo trực quan" }).click()
  await expect(block(page, "Đoạn cuối. Hai")).toBeVisible()
  await saveButton(page).click()
  await expect(page.getByText("Đã lưu version 2")).toBeVisible()
  expect((await latest(id)).text).toBe(SOURCE.replace(P, "<p>Đoạn cuối. Hai</p>"))
})

test("nháp HTML sống qua tải lại", async ({ page }) => {
  const id = await upload()
  await openHtml(page, id)
  await typeAtEnd(page, "Đoạn cuối.", " nháp")
  await expect(page.getByText(/Đã lưu nháp lúc/)).toBeVisible()
  await page.reload()
  await expect(page.getByText("Đang mở bản nháp bạn viết dở.")).toBeVisible()
  await expect(block(page, "Đoạn cuối. nháp")).toBeVisible()
  expect((await latest(id)).number).toBe(1)
})

test("xung đột HTML: không lưu chồng khi chưa đồng ý", async ({ page }) => {
  const id = await upload()
  await openHtml(page, id)
  await typeAtEnd(page, "Đoạn cuối.", " Bản của tôi")
  await saveOther(id, SOURCE.replace(P, "<p>Đoạn của An.</p>"))
  await saveButton(page).click()
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toContainText("vừa lưu version 2")
  await dialog.getByRole("button", { name: "Tiếp tục sửa" }).click()
  await expect(block(page, "Bản của tôi")).toBeVisible()
  expect((await latest(id)).number).toBe(2)
  await saveButton(page).click()
  await dialog.getByRole("button", { name: "Vẫn lưu bản của tôi" }).click()
  await expect(page.getByText("Đã lưu version 3")).toBeVisible()
  expect((await latest(id)).text).toBe(SOURCE.replace(P, "<p>Đoạn cuối. Bản của tôi</p>"))
})

test("file tấn công không chạy trong trình sửa HTML, không ghi gì", async ({ page }) => {
  const id = await upload("attack.html")
  const writes: string[] = []
  const outside: string[] = []
  page.on("request", (r) => {
    const u = new URL(r.url())
    if (u.origin !== ORIGIN) outside.push(r.url())
    if (r.method() !== "GET" && !u.pathname.endsWith("/preview")) writes.push(`${r.method()} ${u.pathname}`)
  })
  await page.goto(readerUrl(id))
  await expect(block(page, "Mỗi kiểm tra")).toHaveAttribute("contenteditable", "true")
  await page.waitForTimeout(3500) // attack.html tự chuyển trang sau 3 giây nếu chạy được
  await expect(frameOf(page).locator("body[data-done]")).toHaveCount(0)
  await expect(frameOf(page).locator("[data-check]")).toHaveCount(0)
  expect(writes).toEqual([])
  expect(outside).toEqual([])
  expect((await frameHandle(page)).url()).toContain("/api/previews/")
})

test("tin nhắn giả từ trong iframe: không tự lưu, lưu thật chỉ còn phần đã sửa", async ({ page }) => {
  const id = await upload()
  await openHtml(page, id)
  const posts = versionPosts(page)
  const realId = await block(page, "Đoạn cuối.").getAttribute("data-marko-e")
  const frame = await frameHandle(page)
  const send = (m: unknown) => frame.evaluate((msg) => window.parent.postMessage(msg, "*"), m)
  await send({ type: "marko:edit", id: "999999:999999", html: "<p>giả</p>" })
  await send({
    type: "marko:edit", id: realId,
    html: '<p>Đoạn <b>an toàn</b><script>window.__forged = 1</script><img src=x onerror="window.__forged = 1"> <a href="javascript:alert(1)">xấu</a></p>',
  })
  await send({ type: "marko:edit-shortcut", key: "save" })
  await page.waitForTimeout(1500)
  expect(posts).toEqual([])
  expect((await latest(id)).number).toBe(1)
  await saveButton(page).click()
  await expect(page.getByText("Đã lưu version 2")).toBeVisible()
  expect(posts.length).toBe(1)
  const { text } = await latest(id)
  expect(text).toBe(SOURCE.replace(P, "<p>Đoạn <b>an toàn</b> xấu</p>"))
  expect(text).not.toMatch(/__forged|onerror|javascript:|<img/)
})

test("không có chữ sửa được: mở mã nguồn kèm thông báo", async ({ page }) => {
  const buffer = Buffer.from('<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Trống</title></head><body><p><i class="x">chữ</i></p></body></html>')
  const res = await api.post(`/api/projects/${projectId}/documents`, { headers: { Origin: ORIGIN }, multipart: { file: { name: "khong-chu.html", mimeType: "text/html", buffer } } })
  expect(res.status(), await res.text()).toBe(201)
  const id = ((await res.json()) as { document: { id: string } }).document.id
  await openSourceFromReason(page, id, "File này không có đoạn chữ nào sửa trực tiếp được.")
  await expect(page.getByRole("textbox", { name: "Mã nguồn HTML" })).toHaveValue(buffer.toString())
})

test("bản sửa không mở được: tự về Xem kèm lý do, mã nguồn mở bằng menu", async ({ page }) => {
  const id = await upload()
  await page.route((u) => u.pathname.endsWith("/preview") && u.search === "?mode=edit", (r) => r.abort())
  await page.goto(readerUrl(id))
  await expect(page.getByText("Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.").first()).toBeVisible()
  await expect(page.getByText("Bạn vẫn sửa được bằng menu Chế độ.")).toBeVisible()
  await page.getByRole("button", { name: "Chế độ: Xem" }).click()
  await page.getByRole("menuitemradio", { name: "Chỉnh sửa" }).click()
  await expect(page.getByRole("textbox", { name: "Mã nguồn HTML" })).toHaveValue(SOURCE)
})

test("member không có nút Sửa và không mở được trình sửa HTML", async ({ browser }) => {
  const id = await upload()
  const ctx = await browser.newContext({ baseURL: BASE_URL, storageState: storagePath("b") })
  const member = await ctx.newPage()
  await member.goto(readerUrl(id))
  await waitReaderReady(member, "Đoạn cuối.")
  await expect(member.getByRole("button", { name: /^Chế độ/ })).toHaveCount(0)
  await member.goto(`${readerUrl(id)}/edit`)
  await waitReaderReady(member, "Đoạn cuối.")
  expect(new URL(member.url()).pathname).toBe(readerUrl(id))
  await expect(member.locator("#doc-editor")).toHaveCount(0)
  await ctx.close()
})

for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
  test(`bố cục HTML ở ${viewport.width}px, có thread bên cạnh`, async ({ browser }) => {
    const touch = viewport.width < 1024
    const ctx = await browser.newContext({ baseURL: BASE_URL, storageState: storagePath("c"), viewport, hasTouch: touch, isMobile: touch })
    const page = await ctx.newPage()
    const id = await upload()
    // Thread cần start, prefix, suffix thật: đo trên trang đọc trước, rồi mới tạo thread và tải lại.
    await page.goto(readerUrl(id))
    const reader = await waitReaderReady(page, QUOTE)
    await threadApi(id, QUOTE, await anchorIn(reader, QUOTE), "Ghi rõ điều kiện đo")
    mkdirSync(SCREENS_DIR, { recursive: true })
    const shot = (name: string) => page.screenshot({ path: join(SCREENS_DIR, `editor-html-${name}-${viewport.width}.png`) })
    await page.goto(readerUrl(id))
    await waitReaderReady(page, QUOTE)
    await expectNoHorizontalScroll(page)
    // Desktop: waitReaderReady vừa chuyển sang Xem. Điện thoại: đã ở Xem từ đầu.
    await page.getByRole("button", { name: "Chế độ: Xem" }).click()
    await page.getByRole("menuitemradio", { name: "Chỉnh sửa" }).click()
    await expect(block(page, "Đoạn cuối.")).toHaveAttribute("contenteditable", "true")
    await typeAtEnd(page, "Đoạn cuối.", " bản nháp")
    await expect(page.getByText(/Đã lưu nháp lúc/)).toBeVisible()
    await expectNoHorizontalScroll(page)
    await shot("visual")
    if (touch) await page.getByRole("button", { name: "Thread (1)" }).click()
    await page.getByText("Ghi rõ điều kiện đo").click()
    // Viewer không đặt selection, chỉ vẽ highlight (CSS Highlight API) và cuộn tới đoạn.
    await expect.poll(async () => readHighlightTexts(await frameHandle(page))).toContain(QUOTE)
    await shot("thread")
    await openPreview(page)
    await expect(page.frameLocator('iframe[title="Bản xem trước"]').getByText("bản nháp")).toBeVisible()
    await shot("preview")
    await expectNoHorizontalScroll(page)
    await ctx.close()
  })
}
