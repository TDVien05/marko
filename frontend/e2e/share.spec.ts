import { expect, test, type APIRequestContext, type Browser, type Frame, type Page } from "@playwright/test"
import { apiFor, createProject, deleteProject, documentDetail, threadsOf, uploadApi } from "./support/api"
import { BASE_URL, readState, storagePath } from "./support/env"
import { waitForLink } from "./support/mail"
import { expectNoHorizontalScroll, readHighlightTexts, selectWholeElement, threadWith, waitReaderReady } from "./support/ui"

// Chia sẻ từng tài liệu và sửa thẳng trên trang đọc (plan-share mục 8, E2E mới, có sửa mục 13).
// Admin là A (chủ project). C không phải thành viên project: mọi quyền của C đến từ chia sẻ.
const QUOTE = "Trang đọc phải hiện nội dung trong hai giây"
const SCRIPT_NOTICE = "Biểu đồ, tab và phần chỉ hiện khi JavaScript chạy sẽ trống hoặc bị ẩn ở đây."

test.use({ storageState: storagePath("a") })

let api: APIRequestContext
let projectId = ""
let name = ""

test.beforeAll(async () => {
  api = await apiFor("a")
  name = `E2E chia sẻ ${Date.now().toString(36)}`
  projectId = (await createProject(api, name)).id
})

test.afterAll(() => deleteProject(api, projectId, name))

let count = 0
const newDoc = async (file = "editor.md") =>
  (await uploadApi(api, `/api/projects/${projectId}/documents`, `chia-sẻ-${++count}${file.endsWith(".html") ? ".html" : ".md"}`, file)).document!.id
const readerPath = (id: string) => `/p/${projectId}/d/${id}`
const latest = async (id: string) => {
  const d = await documentDetail(api, id)
  return { number: d.latestVersion, text: await (await api.get(`/api/versions/${d.versions[0].id}/download`)).text() }
}
const surface = (page: Page) => page.getByRole("textbox", { name: "Nội dung tài liệu" })
const saveButton = (page: Page) => page.getByRole("button", { name: "Lưu", exact: true })
const shareButton = (page: Page) => page.getByRole("button", { name: "Chia sẻ", exact: true })
const commentFromSelection = async (page: Page, body: string) => {
  await page.getByRole("button", { name: "Comment", exact: true }).click()
  await page.getByRole("combobox", { name: "Nội dung comment" }).pressSequentially(body)
  await page.getByRole("button", { name: "Gửi comment", exact: true }).click()
  await expect(threadWith(page, body)).toBeVisible()
}

/** Mở hộp Chia sẻ, thêm email với vai trò (mặc định: người xem), rồi đóng. */
async function shareTo(page: Page, email: string, role?: string) {
  await shareButton(page).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("Email người được chia sẻ").fill(email)
  if (role) {
    await dialog.getByRole("combobox", { name: "Vai trò của người được thêm" }).click()
    await page.getByRole("option", { name: role, exact: true }).click()
  }
  await dialog.getByRole("button", { name: "Gửi", exact: true }).click()
  await expect(dialog.getByText("Đã gửi")).toBeVisible()
  await dialog.getByRole("button", { name: "Xong", exact: true }).click()
  await expect(dialog).toBeHidden()
}

/** Đổi hoặc xoá quyền của một người đã có trong hộp Chia sẻ. */
async function setPersonRole(page: Page, email: string, role: string) {
  await shareButton(page).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("combobox", { name: `Quyền của ${email}` }).click()
  await page.getByRole("option", { name: role, exact: true }).click()
  await dialog.getByRole("button", { name: "Xong", exact: true }).click()
  await expect(dialog).toBeHidden()
}

async function setLinkRole(page: Page, option: "Hạn chế" | "Bất kỳ ai có đường liên kết") {
  await shareButton(page).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("combobox", { name: "Quyền truy cập chung" }).click()
  await page.getByRole("option", { name: option, exact: true }).click()
  await dialog.getByRole("button", { name: "Xong", exact: true }).click()
  await expect(dialog).toBeHidden()
}

async function asUser(browser: Browser, who: "a" | "b" | "c", viewport?: { width: number; height: number }) {
  const touch = !!viewport && viewport.width < 1024
  const ctx = await browser.newContext({ baseURL: BASE_URL, storageState: storagePath(who), viewport, hasTouch: touch, isMobile: touch })
  return { ctx, page: await ctx.newPage() }
}

// 1. Admin mời C làm người xem qua hộp Chia sẻ; C mở link trong mail.
test("1. C mở link trong mail: đọc được, không thread, không version hay link project, không gọi API project", async ({ browser, page }) => {
  const id = await newDoc()
  await page.goto(readerPath(id))
  await waitReaderReady(page, QUOTE)
  const c = readState().users.c.email
  await shareTo(page, c)

  const link = await waitForLink(c, "đã chia sẻ", new RegExp(`(\\/p\\/${projectId}\\/d\\/${id})`))
  const { ctx, page: cp } = await asUser(browser, "c")
  const apiCalls: string[] = []
  cp.on("request", (r) => { if (r.url().includes("/api/")) apiCalls.push(new URL(r.url()).pathname) })
  try {
    await cp.goto(link)
    await waitReaderReady(cp, QUOTE)
    await expect(cp.getByRole("button", { name: /^Thread/ })).toHaveCount(0)
    await expect(cp.getByRole("combobox", { name: "Chọn version" })).toHaveCount(0)
    await expect(cp.getByRole("link", { name: /^Về project/ })).toHaveCount(0)
    await expect(cp.getByRole("button", { name: /^Chế độ/ })).toHaveCount(0)
    expect(apiCalls.filter((p) => p.startsWith("/api/projects"))).toEqual([])
  } finally {
    await ctx.close()
  }
})

// 2. Nâng C lên bình luận rồi chỉnh sửa: C comment, sửa, lưu version 2 trên cùng trang.
test("2. Người bình luận comment được; nâng lên chỉnh sửa thì lưu version 2 tại chỗ", async ({ browser, page }) => {
  const id = await newDoc()
  await page.goto(readerPath(id))
  await waitReaderReady(page, QUOTE)
  const c = readState().users.c.email
  await shareTo(page, c, "Người bình luận")

  const { ctx, page: cp } = await asUser(browser, "c")
  try {
    await cp.goto(readerPath(id))
    await waitReaderReady(cp, QUOTE)
    await selectWholeElement(cp, cp.frameLocator("#doc-frame").locator("p", { hasText: QUOTE }))
    await commentFromSelection(cp, "C bình luận đoạn này")

    await setPersonRole(page, c, "Người chỉnh sửa")
    await cp.goto(readerPath(id))
    await expect(surface(cp)).toBeVisible()
    await surface(cp).getByText("Câu cuối cùng.").click()
    await cp.keyboard.press("End")
    await cp.keyboard.type(" C sửa.")
    await saveButton(cp).click()
    await expect(cp.getByText("Đã lưu version 2")).toBeVisible()
    const { number, text } = await latest(id)
    expect(number).toBe(2)
    expect(text).toContain("Câu cuối cùng. C sửa.")
  } finally {
    await ctx.close()
  }
})

// 3. Bật link người xem: khách đọc được; tắt link thì khách bị đưa tới đăng nhập với next đúng.
test("3. Link người xem: khách đọc được, thấy nút đăng nhập; tắt link rồi tải lại thì tới trang đăng nhập có next", async ({ browser, page }) => {
  const id = await newDoc()
  await page.goto(readerPath(id))
  await waitReaderReady(page, QUOTE)
  await setLinkRole(page, "Bất kỳ ai có đường liên kết")

  // Không kế thừa storageState của test.use: khách phải thật sự chưa đăng nhập.
  const anon = await browser.newContext({ baseURL: BASE_URL, storageState: { cookies: [], origins: [] } })
  const ap = await anon.newPage()
  try {
    await ap.goto(readerPath(id))
    await waitReaderReady(ap, QUOTE)
    await expect(ap.getByRole("link", { name: "Đăng nhập", exact: true })).toBeVisible()

    await setLinkRole(page, "Hạn chế")
    await ap.reload()
    await expect(ap).toHaveURL(/\/login/)
    expect(new URL(ap.url()).searchParams.get("next")).toBe(readerPath(id))
  } finally {
    await anon.close()
  }
})

// 4. "Được chia sẻ với tôi" ở trang chủ; xoá quyền thì biến mất.
test("4. Được chia sẻ với tôi hiện trên trang chủ; xoá quyền thì biến mất", async ({ browser, page }) => {
  const id = await newDoc()
  await page.goto(readerPath(id))
  await waitReaderReady(page, QUOTE)
  const c = readState().users.c.email
  await shareTo(page, c)

  const { ctx, page: cp } = await asUser(browser, "c")
  const item = cp.locator(`a[href="${readerPath(id)}"]`)
  try {
    await cp.goto("/")
    await expect(cp.getByRole("heading", { name: "Được chia sẻ với tôi" })).toBeVisible()
    await expect(item).toBeVisible()

    await setPersonRole(page, c, "Xoá quyền")
    await cp.goto("/")
    await expect(item).toHaveCount(0)
    await cp.goto(readerPath(id))
    await expect(cp.getByText("Không tìm thấy tài liệu")).toBeVisible()
  } finally {
    await ctx.close()
  }
})

// 5. Chữ chưa lưu đứng trước đoạn đích: comment đúng đoạn khi chuyển sang Xem; chữ vừa gõ thì báo, không POST.
test("5. Markdown: comment đúng đoạn dù có chữ chưa lưu ở trước; chữ vừa gõ thì báo, không gửi comment", async ({ page }) => {
  const id = await newDoc()
  const TARGET = "Đoạn mở đầu có" // cả đoạn văn; chữ chưa lưu nằm ở tiêu đề phía trên
  await page.goto(readerPath(id))
  await expect(surface(page)).toBeVisible()
  const MARK = "Comment đoạn đo"
  await surface(page).getByText("Kế hoạch phát hành 2.4").click()
  await page.keyboard.press("End")
  await page.keyboard.type(" (chưa lưu)")
  await selectWholeElement(page, surface(page).getByText(TARGET))
  await commentFromSelection(page, MARK)

  await surface(page).getByText("Câu cuối cùng.").click()
  await page.keyboard.press("Control+End")
  await page.keyboard.press("Enter")
  await page.keyboard.type("Chữ vừa gõ tại đây")
  const posts: string[] = []
  page.on("request", (r) => { if (r.method() === "POST" && r.url().includes("/threads")) posts.push(r.url()) })
  await selectWholeElement(page, surface(page).getByText("Chữ vừa gõ tại đây"))
  await page.getByRole("button", { name: "Comment", exact: true }).click()
  await expect(page.getByText("Không tìm thấy đoạn này trong version đã lưu. Hãy lưu rồi comment, hoặc chuyển sang Xem.")).toBeVisible()
  expect(posts).toEqual([])

  const frame: Frame = await waitReaderReady(page, QUOTE)
  await expect.poll(() => readHighlightTexts(frame).then((t) => t.some((x) => x.includes(TARGET)))).toBe(true)
  const thread = (await threadsOf(api, id)).threads.find((t) => t.comments.some((c) => c.body === MARK))
  expect(thread?.anchor?.exact).toContain(TARGET)
  expect((await latest(id)).text).not.toContain("Chữ chưa lưu")
})

// 5 (HTML): cùng cách, đoạn đích là đoạn mở đầu của edit.html.
test("5. HTML: comment đúng đoạn dù có chữ chưa lưu ở trước", async ({ page }) => {
  const id = await newDoc("edit.html")
  await page.goto(readerPath(id))
  const editor = page.frameLocator("#doc-editor")
  const block = (text: string) => editor.locator("[data-marko-e]", { hasText: text }).first()
  const HTML_QUOTE = "Đoạn mở đầu có đậm, nghiêng và emoji"
  await expect(block("Báo cáo thử sửa")).toHaveAttribute("contenteditable", "true")
  await block("Báo cáo thử sửa").click()
  await page.keyboard.press("End")
  await page.keyboard.type(" (chưa lưu)")
  await selectWholeElement(page, block(HTML_QUOTE))
  await commentFromSelection(page, "Comment HTML")

  const frame = await waitReaderReady(page, HTML_QUOTE)
  await expect.poll(() => readHighlightTexts(frame).then((t) => t.some((x) => x.includes(HTML_QUOTE)))).toBe(true)
  const thread = (await threadsOf(api, id)).threads.find((t) => t.comments.some((c) => c.body === "Comment HTML"))
  expect(thread?.anchor?.exact).toContain(HTML_QUOTE)
})

// 6. Lưu hai lần liên tiếp không rời trang, gõ tiếp được ngay.
test("6. Lưu hai lần liên tiếp không tải lại trang; gõ tiếp được ngay", async ({ page }) => {
  const id = await newDoc()
  await page.goto(readerPath(id))
  await expect(surface(page)).toBeVisible()
  await page.evaluate(() => { (window as unknown as { __noReload: number }).__noReload = 1 })

  await surface(page).getByText("Câu cuối cùng.").click()
  await page.keyboard.press("End")
  await page.keyboard.type(" lần một")
  await saveButton(page).click()
  await expect(page.getByText("Đã lưu version 2")).toBeVisible()

  await surface(page).getByText("lần một").click()
  await page.keyboard.press("End")
  await page.keyboard.type(" lần hai")
  await saveButton(page).click()
  await expect(page.getByText("Đã lưu version 3")).toBeVisible()

  await surface(page).getByText("lần hai").click()
  await page.keyboard.press("End")
  await page.keyboard.type(" tiếp")
  await expect(surface(page)).toContainText("lần hai tiếp")
  expect(new URL(page.url()).pathname).toBe(readerPath(id))
  expect(await page.evaluate(() => (window as unknown as { __noReload?: number }).__noReload)).toBe(1)
  expect((await latest(id)).number).toBe(3)
})

// 7. HTML có <script>: mở thẳng ở Chỉnh sửa kèm thông báo; bấm "Chuyển sang Xem" thì script chạy.
test("7. HTML có script mở thẳng ở Chỉnh sửa; Chuyển sang Xem thì script chạy", async ({ page }) => {
  const id = await newDoc("attack.html")
  await page.goto(readerPath(id))
  await expect(page.getByText(SCRIPT_NOTICE)).toBeVisible()
  await expect(page.frameLocator("#doc-editor").locator("[data-marko-e]", { hasText: "Mỗi kiểm tra" }).first()).toHaveAttribute("contenteditable", "true")

  await page.getByRole("button", { name: "Chuyển sang Xem", exact: true }).click()
  const frame = await waitReaderReady(page, "Mỗi kiểm tra")
  await expect.poll(() => frame.locator("[data-check]").count()).toBeGreaterThan(0)
})

// 8. Điện thoại 375px: hộp Chia sẻ và đổi chế độ dùng được, không cuộn ngang.
test("8. 375px: hộp Chia sẻ và đổi chế độ dùng được, không cuộn ngang", async ({ browser }) => {
  const { ctx, page } = await asUser(browser, "a", { width: 375, height: 812 })
  try {
    const id = await newDoc()
    await page.goto(readerPath(id))
    await waitReaderReady(page, QUOTE)
    await expectNoHorizontalScroll(page)

    await shareButton(page).tap()
    const dialog = page.getByRole("dialog")
    await expect(dialog.getByLabel("Email người được chia sẻ")).toBeVisible()
    await expectNoHorizontalScroll(page)
    await dialog.getByRole("button", { name: "Xong", exact: true }).tap()
    await expect(dialog).toBeHidden()

    await page.getByRole("button", { name: "Chế độ: Xem" }).tap()
    await page.getByRole("menuitemradio", { name: "Chỉnh sửa" }).tap()
    await expect(surface(page)).toBeVisible()
    await expectNoHorizontalScroll(page)
    await expect(page.getByRole("button", { name: "Chế độ: Chỉnh sửa" })).toBeVisible()
  } finally {
    await ctx.close()
  }
})
