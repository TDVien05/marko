import { mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test, type APIRequestContext, type Page } from "@playwright/test"
import { addMember, apiFor, createProject, createThreadApi, deleteProject, docVersionId, documentDetail, uploadApi } from "./support/api"
import { BASE_URL, ORIGIN, SCREENS_DIR, fixture, readState, storagePath } from "./support/env"
import { expectNoHorizontalScroll, waitReaderReady } from "./support/ui"

// Sửa Markdown trên web (docs/EDITOR.md, EDIT-1 tới EDIT-10).
const SOURCE = readFileSync(fixture("editor.md"), "utf8")
const QUOTE = "Trang đọc phải hiện nội dung trong hai giây"

let api: APIRequestContext
let projectId = ""
let name = ""

test.use({ storageState: storagePath("b") })

test.beforeAll(async () => {
  api = await apiFor("b") // B làm admin: 60 lần upload/giờ của A đã dùng cho các spec khác
  name = `E2E trình sửa ${Date.now().toString(36)}`
  projectId = (await createProject(api, name)).id
  await addMember(projectId, "c", readState().users.c.email, "b")
})

test.afterAll(() => deleteProject(api, projectId, name))

let count = 0
const newDoc = async (file = "editor.md") =>
  (await uploadApi(api, `/api/projects/${projectId}/documents`, `sửa-${++count}.md`, file)).document!.id
const readerUrl = (id: string) => `/p/${projectId}/d/${id}`
const surface = (page: Page) => page.getByRole("textbox", { name: "Nội dung tài liệu" })
const saveButton = (page: Page) => page.getByRole("button", { name: "Lưu", exact: true })
const latest = async (id: string) => {
  const d = await documentDetail(api, id)
  return { number: d.latestVersion, text: await (await api.get(`/api/versions/${d.versions[0].id}/download`)).text() }
}
// Admin trên desktop mở thẳng ở Chỉnh sửa; trình sửa là một phần của trang đọc.
async function openEditor(page: Page, id: string) {
  await page.goto(readerUrl(id))
  await expect(surface(page)).toBeVisible()
}
// Trên điện thoại trang đọc mở ở Xem, nên phải đổi chế độ bằng menu.
async function openPreview(page: Page) {
  await page.getByRole("button", { name: /^Hành động cho (?!comment)/ }).click()
  await page.getByRole("menuitem", { name: "Xem trước bản chưa lưu" }).click()
}
// Rời trang bằng link trên thanh đầu (đi qua chặn điều hướng của trình sửa, không tải lại trang).
const leaveToProject = (page: Page) => page.getByRole("link", { name: /^Về project/ }).click()
async function typeAtEnd(page: Page, text: string, insert: string) {
  await surface(page).getByText(text).first().click()
  await page.keyboard.press("End")
  await page.keyboard.type(insert)
}
async function saveOther(id: string, content: string) {
  const res = await api.post(`/api/documents/${id}/versions`, { headers: { Origin: ORIGIN }, multipart: { file: { name: "a.md", mimeType: "text/markdown", buffer: Buffer.from(content) } } })
  expect(res.status(), await res.text()).toBe(201)
}

test("sửa một đoạn: file tải về chỉ khác ở đoạn đó", async ({ page }) => {
  const errors: string[] = [] // trừ ảnh chưa upload trong fixture, trang đọc vốn báo như vậy
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("so-do.png")) errors.push(m.text()) })
  page.on("pageerror", (e) => errors.push(String(e)))
  const id = await newDoc()
  await page.goto(readerUrl(id))
  await openEditor(page, id)
  await typeAtEnd(page, "Câu cuối cùng.", " Thêm tiếng Việt: 1 * 2 * 3.")
  await saveButton(page).click()
  await expect(page.getByText("Đã lưu version 2")).toBeVisible()
  await waitReaderReady(page, "Thêm tiếng Việt: 1 * 2 * 3.")
  const { number, text } = await latest(id)
  expect(number).toBe(2)
  expect(text.replace(/Câu cuối cùng\..*/, "Câu cuối cùng.")).toBe(SOURCE)
  expect(text).toContain("Thêm tiếng Việt")
  expect(errors).toEqual([])
})

test("không sửa thì không tạo version, kể cả bấm Ctrl+S", async ({ page }) => {
  const id = await newDoc()
  await openEditor(page, id)
  await expect(saveButton(page)).toBeDisabled()
  await surface(page).getByText("Câu cuối cùng.").click()
  await page.keyboard.press("Control+s")
  await expect(page.getByText("Nội dung chưa đổi")).toBeVisible()
  // Gõ rồi hoàn tác cũng là không đổi: sau khi ghi nháp, nút Lưu tắt lại.
  await page.keyboard.type("x")
  await page.keyboard.press("Control+z")
  await expect(saveButton(page)).toBeDisabled()
  expect(new URL(page.url()).pathname).toBe(readerUrl(id))
  expect((await latest(id)).number).toBe(1)
})

test("phím tắt, bảng và khối khoá", async ({ page }) => {
  const id = await newDoc()
  await openEditor(page, id)
  await surface(page).getByText("Câu cuối cùng.").dblclick()
  await page.keyboard.press("Home")
  await page.keyboard.press("Shift+End")
  await page.keyboard.press("Control+b")
  await typeAtEnd(page, "Mục dấu sao", " **gõ tắt** và *nghiêng*")
  await typeAtEnd(page, "80%", " trở lên")
  await expect(surface(page).getByText("<details><summary>HTML thô</summary>")).toBeVisible()
  await expect(surface(page).locator("details")).toHaveCount(0)
  await saveButton(page).click()
  await expect(page.getByText("Đã lưu version 2")).toBeVisible()
  const { text } = await latest(id)
  expect(text).toContain("**Câu cuối cùng.**")
  expect(text).toContain("80% trở lên")
  expect(text).toMatch(/^[*-] +Mục dấu sao \*\*gõ tắt\*\* và \*nghiêng\*$/m)
  const table = /\| Tiêu chí[\s\S]*?\n\n/
  const list = /[*-] +Mục dấu sao[\s\S]*?\n\n/
  const rest = (s: string) => s.replace(table, "").replace(list, "")
  expect(rest(text).replace("**Câu cuối cùng.**", "Câu cuối cùng.")).toBe(rest(SOURCE))
})

test("member không có nút Sửa và không mở được trình sửa; version cũ cũng không có nút", async ({ page, browser }) => {
  const id = await newDoc()
  await saveOther(id, "# Bản hai\n")
  await page.goto(`${readerUrl(id)}?v=1`)
  await waitReaderReady(page, QUOTE)
  await expect(page.getByRole("button", { name: /^Chế độ/ })).toHaveCount(0)

  const ctx = await browser.newContext({ baseURL: BASE_URL, storageState: storagePath("c") })
  const member = await ctx.newPage()
  await member.goto(readerUrl(id))
  await waitReaderReady(member, "Bản hai")
  await expect(member.getByRole("button", { name: /^Chế độ/ })).toHaveCount(0)
  // Đường /edit cũ chuyển về trang đọc, không có trình sửa.
  await member.goto(`${readerUrl(id)}/edit`)
  await waitReaderReady(member, "Bản hai")
  expect(new URL(member.url()).pathname).toBe(readerUrl(id))
  await expect(member.locator("#doc-editor")).toHaveCount(0)
  await ctx.close()
})

test("nháp sống qua tải lại, thoát hỏi trước, bỏ nháp lấy bản mới nhất", async ({ page }) => {
  const id = await newDoc()
  await openEditor(page, id)
  await typeAtEnd(page, "Câu cuối cùng.", " Viết dở")
  await expect(page.getByText(/Đã lưu nháp lúc/)).toBeVisible()
  await typeAtEnd(page, "Viết dở", " ngay trước khi tải lại")
  await page.reload()
  await expect(page.getByText("Đang mở bản nháp bạn viết dở.")).toBeVisible()
  await expect(surface(page)).toContainText("Viết dở ngay trước khi tải lại")

  // Rời trang khi còn nháp: không hỏi, lần mở sau vẫn có chữ đó.
  await page.goto(readerUrl(id))
  await expect(page.getByRole("alertdialog")).toHaveCount(0)
  await expect(surface(page)).toContainText("Viết dở ngay trước khi tải lại")
  await saveOther(id, "# Bản của người khác\n")
  await openEditor(page, id)
  await expect(page.getByText("Đã có version 2. Bạn đang sửa từ version 1.")).toBeVisible()
  await page.getByRole("button", { name: "Bỏ nháp, lấy bản mới nhất" }).click()
  await page.getByRole("button", { name: "Bỏ bản nháp" }).click()
  await expect(surface(page)).toHaveText("Bản của người khác")
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("marko:edit:")))).toEqual([])

  // Rời trang trong vòng 1 giây sau khi gõ, rồi Back: chữ vẫn còn.
  await openEditor(page, id)
  await typeAtEnd(page, "Bản của người khác", " vội")
  await leaveToProject(page)
  await page.goBack()
  await expect(surface(page)).toHaveText("Bản của người khác vội")
})

test("không ghi được nháp thì báo và chặn khi rời trang", async ({ page }) => {
  const id = await newDoc()
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, v) { if (k.startsWith("marko:edit:")) throw new DOMException("đầy", "QuotaExceededError"); set.call(this, k, v) }
  })
  await openEditor(page, id)
  await typeAtEnd(page, "Câu cuối cùng.", " mới")
  await leaveToProject(page)
  await expect(page.getByRole("alertdialog")).toContainText("mất phần bạn vừa sửa")
  await expect(page.getByRole("button", { name: "Giữ nháp và thoát" })).toHaveCount(0)
  await page.getByRole("button", { name: "Tiếp tục sửa" }).click()
  await expect(page.getByText("Chưa lưu được nháp")).toBeVisible()
  await expect(surface(page)).toContainText("Câu cuối cùng. mới")
})

test("xung đột: không lưu chồng khi chưa đồng ý", async ({ page }) => {
  const id = await newDoc()
  await openEditor(page, id)
  await typeAtEnd(page, "Câu cuối cùng.", " Bản của tôi")
  await saveOther(id, "# Bản của An\n")
  await saveButton(page).click()
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toContainText("vừa lưu version 2")
  await dialog.getByRole("button", { name: "Tiếp tục sửa" }).click()
  await expect(surface(page)).toContainText("Bản của tôi")
  expect((await latest(id)).number).toBe(2)
  await saveButton(page).click()
  await dialog.getByRole("button", { name: "Vẫn lưu bản của tôi" }).click()
  await expect(page.getByText("Đã lưu version 3")).toBeVisible()
  expect((await latest(id)).text).toContain("Bản của tôi")
})

test("lưu lỗi thì chữ còn nguyên, lưu lại được", async ({ page }) => {
  const id = await newDoc()
  await openEditor(page, id)
  await typeAtEnd(page, "Câu cuối cùng.", " giữ lại")
  await page.route("**/versions?base=*", (r) => r.abort())
  await saveButton(page).click()
  await expect(page.getByRole("alert")).toContainText("Nội dung bạn viết vẫn còn nguyên")
  await expect(surface(page)).toContainText("giữ lại")
  await page.unroute("**/versions?base=*")
  await typeAtEnd(page, "giữ lại", " tiếp")
  await saveButton(page).click()
  await expect(page.getByText("Đã lưu version 2")).toBeVisible()
  expect((await latest(id)).text).toContain("giữ lại tiếp")
})

test("mất phản hồi sau khi server đã lưu: lưu lại không tạo thêm version", async ({ page }) => {
  const id = await newDoc()
  await openEditor(page, id)
  await typeAtEnd(page, "Câu cuối cùng.", " một lần")
  await page.route("**/versions?base=*", async (r) => { await r.fetch(); await r.abort() }, { times: 1 })
  await saveButton(page).click()
  await expect(page.getByRole("alert")).toBeVisible()
  await saveButton(page).click()
  await expect(page.getByText("Đã lưu version 2")).toBeVisible()
  expect((await latest(id)).number).toBe(2)
})

test("hết phiên khi lưu: đăng nhập lại vẫn còn nháp", async ({ page, context }) => {
  const id = await newDoc()
  await openEditor(page, id)
  await typeAtEnd(page, "Câu cuối cùng.", " trước khi hết phiên")
  const cookies = await context.cookies()
  await context.clearCookies()
  await saveButton(page).click()
  await expect(page).toHaveURL(/\/login/)
  await context.addCookies(cookies)
  await openEditor(page, id)
  await expect(surface(page)).toContainText("trước khi hết phiên")
})

test("xem trước bằng bản render của server, hết hạn thì tự tạo lại", async ({ page }) => {
  const id = await newDoc()
  await openEditor(page, id)
  await typeAtEnd(page, "Câu cuối cùng.", " Xem thử")
  let posts = 0
  page.on("request", (r) => { if (r.method() === "POST" && r.url().includes("/preview")) posts++ })
  // Lần đầu trả về ID không tồn tại, giống bản xem trước đã hết hạn.
  await page.route("**/preview?mode=view", async (r) => {
    if (posts > 1) return r.continue()
    await r.fulfill({ status: 201, json: { id: "00000000-0000-4000-8000-000000000000", warnings: [] } })
  })
  await openPreview(page)
  const frame = page.frameLocator('iframe[title="Bản xem trước"]')
  await expect(frame.getByText("Câu cuối cùng. Xem thử")).toBeVisible()
  await expect(page.getByText("Đây là bản xem trước, chưa lưu.")).toBeVisible()
  expect(posts).toBe(2)
  await expect(page.locator("iframe")).toHaveAttribute("sandbox", "allow-scripts allow-popups allow-popups-to-escape-sandbox")
  await page.getByRole("button", { name: "Quay lại sửa" }).click()
  await expect(surface(page)).toContainText("Xem thử")
  expect((await latest(id)).number).toBe(1)
})

test("sửa mã nguồn rồi quay lại trực quan, chỗ khác giữ nguyên", async ({ page }) => {
  const id = await newDoc()
  await openEditor(page, id)
  await typeAtEnd(page, "Câu cuối cùng.", " Một")
  await page.getByRole("button", { name: /^Hành động cho (?!comment)/ }).click()
  await page.getByRole("menuitem", { name: "Sửa mã nguồn" }).click()
  const source = page.getByRole("textbox", { name: "Mã nguồn Markdown" })
  await expect(source).toHaveValue(SOURCE.replace("Câu cuối cùng.", "Câu cuối cùng. Một"))
  await source.fill((await source.inputValue()).replace("cùng. Một", "cùng. Hai"))
  await page.getByRole("button", { name: /^Hành động cho (?!comment)/ }).click()
  await page.getByRole("menuitem", { name: "Soạn thảo trực quan" }).click()
  await expect(surface(page)).toContainText("Câu cuối cùng. Hai")
  await saveButton(page).click()
  await expect(page.getByText("Đã lưu version 2")).toBeVisible()
  expect((await latest(id)).text).toBe(SOURCE.replace("Câu cuối cùng.", "Câu cuối cùng. Hai"))
})

test("file tấn công không chạy được trong trình sửa, dán HTML cũng vậy", async ({ page }) => {
  const id = await newDoc("attack.md")
  const outside: string[] = []
  page.on("request", (r) => { if (new URL(r.url()).origin !== ORIGIN) outside.push(r.url()) })
  await openEditor(page, id)
  await surface(page).getByText("Đoạn này phải hiển thị").click()
  await page.evaluate(() => {
    const data = new DataTransfer()
    data.setData("text/html", `<h2>Dán</h2><p style="color:red">chữ <b>đậm</b><script>window.__marko_attack='paste'</script><img src=x onerror="window.__marko_attack='paste'"> <a href="javascript:alert(1)">xấu</a></p>`)
    document.querySelector("#doc-editor")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(surface(page).locator("strong", { hasText: "đậm" })).toBeVisible()
  await expect(surface(page).locator('script, iframe, form, [onerror], [onclick], [style*="color"], a[href^="javascript"]')).toHaveCount(0)
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => (window as { __marko_attack?: string }).__marko_attack)).toBeUndefined()
  expect(outside).toEqual([])
})

for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
  test(`bố cục ở ${viewport.width}px, có thread bên cạnh`, async ({ browser }) => {
    const touch = viewport.width < 1024
    const ctx = await browser.newContext({ baseURL: BASE_URL, storageState: storagePath("b"), viewport, hasTouch: touch, isMobile: touch })
    const page = await ctx.newPage()
    const id = await newDoc()
    await createThreadApi(api, id, await docVersionId(api, id), QUOTE, "Ghi rõ điều kiện đo")
    mkdirSync(SCREENS_DIR, { recursive: true })
    const shot = (name: string) => page.screenshot({ path: join(SCREENS_DIR, `editor-${name}-${viewport.width}.png`) })
    await page.goto(readerUrl(id))
    await waitReaderReady(page, QUOTE)
    await expectNoHorizontalScroll(page)
    await shot("reader")
    // Desktop: waitReaderReady vừa chuyển sang Xem. Điện thoại: đã ở Xem từ đầu.
    await page.getByRole("button", { name: "Chế độ: Xem" }).click()
    await page.getByRole("menuitemradio", { name: "Chỉnh sửa" }).click()
    await typeAtEnd(page, "Kế hoạch phát hành 2.4", " bản nháp")
    await expect(page.getByText(/Đã lưu nháp lúc/)).toBeVisible()
    await expectNoHorizontalScroll(page)
    await shot("visual")
    if (touch) await page.getByRole("button", { name: "Thread (1)" }).click()
    await page.getByText("Ghi rõ điều kiện đo").click()
    // Trong trình sửa Markdown, thread được tô bằng class marko-active (không đặt vùng chọn).
    await expect.poll(() => page.locator(".marko-active").allTextContents().then((t) => t.join(""))).toBe(QUOTE)
    await shot("thread")
    await openPreview(page)
    await expect(page.frameLocator('iframe[title="Bản xem trước"]').getByText("bản nháp")).toBeVisible()
    await shot("preview")
    await expectNoHorizontalScroll(page)
    await page.getByRole("button", { name: "Quay lại sửa" }).click()
    await saveOther(id, "# Khác\n")
    await saveButton(page).click()
    await expect(page.getByRole("alertdialog")).toBeVisible()
    await page.waitForTimeout(400) // hiệu ứng mở hộp thoại
    await shot("conflict")
    await ctx.close()
  })
}

test("mục lục đánh dấu mục đang đọc khi sửa; cột thread ẩn khi trống, mở khi cần", async ({ page }) => {
  const id = await newDoc()
  await saveOther(id, "# Tên\n\n## Một\n\n" + "Chữ dài.\n\n".repeat(60) + "## Hai\n\n" + "Chữ nữa.\n\n".repeat(60))
  await openEditor(page, id)
  const toc = page.getByRole("navigation", { name: "Mục lục" })
  await expect(toc.getByRole("button")).toHaveText(["Một", "Hai"]) // H1 duy nhất là tên tài liệu nên không lặp lại
  await toc.getByRole("button", { name: "Hai" }).click()
  await expect(toc.getByRole("button", { name: "Hai" })).toHaveAttribute("aria-current", "location")

  const toggle = page.getByRole("button", { name: "Thread (0)" })
  await expect(toggle).toHaveAttribute("aria-expanded", "false")
  await toggle.click()
  await page.getByRole("button", { name: "Comment cho cả tài liệu" }).click()
  await expect(page.getByRole("combobox", { name: "Nội dung comment" })).toBeFocused()
})
