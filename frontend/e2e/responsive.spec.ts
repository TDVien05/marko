import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { expect, test, type Browser, type Page } from "@playwright/test"
import { apiFor, createProject, createThreadApi, docVersionId, replyApi, uploadApi } from "./support/api"
import { BASE_URL, SCREENS_DIR, readState, recordProject, storagePath, type Who } from "./support/env"
import { expectNoHorizontalScroll, selectWholeElement, threadWith, waitReaderReady } from "./support/ui"

// SPEC mục 12: bố cục không tràn ngang ở 375px, luồng comment bằng nút dưới cùng trên màn cảm ứng, ảnh chụp màn hình.
const QUOTE = "Đoạn văn này sẽ được góp ý trong bài kiểm thử E2E."
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 375, height: 812 },
]
const doc = (page: Page) => page.frameLocator("#doc-frame")

let projectId = ""
let mdId = ""
let htmlId = ""

async function openPage(browser: Browser, opts: { viewport: { width: number; height: number }; who?: Who; touch?: boolean }) {
  const ctx = await browser.newContext({
    baseURL: BASE_URL,
    viewport: opts.viewport,
    storageState: opts.who ? storagePath(opts.who) : undefined,
    hasTouch: opts.touch,
    isMobile: opts.touch,
  })
  return { ctx, page: await ctx.newPage() }
}

async function snapshot(page: Page, name: string, width: number) {
  mkdirSync(SCREENS_DIR, { recursive: true })
  await page.screenshot({ path: join(SCREENS_DIR, `${name}-${width}.png`), fullPage: true })
}

test.beforeAll(async () => {
  const api = await apiFor("a")
  const name = `E2E bố cục ${Date.now().toString(36)}`
  const project = await createProject(api, name)
  projectId = project.id
  recordProject(projectId, name)
  mdId = (await uploadApi(api, `/api/projects/${projectId}/documents`, "sample.md", "sample.md")).document!.id
  htmlId = (await uploadApi(api, `/api/projects/${projectId}/documents`, "sample.html", "sample.html")).document!.id
})

for (const viewport of VIEWPORTS) {
  test.describe(`bố cục ${viewport.width}px`, () => {
    test("trang đăng nhập", async ({ browser }) => {
      const { ctx, page } = await openPage(browser, { viewport })
      try {
        await page.goto("/login")
        await expect(page.getByLabel("Email", { exact: true })).toBeVisible()
        await expectNoHorizontalScroll(page)
        await snapshot(page, "login", viewport.width)
      } finally {
        await ctx.close()
      }
    })

    test("trang danh sách project", async ({ browser }) => {
      const { ctx, page } = await openPage(browser, { viewport, who: "a" })
      try {
        await page.goto("/")
        await expect(page.getByRole("heading", { name: "Project", exact: true })).toBeVisible()
        await expectNoHorizontalScroll(page)
        await snapshot(page, "projects", viewport.width)
      } finally {
        await ctx.close()
      }
    })

    test("trang tài liệu của project", async ({ browser }) => {
      const { ctx, page } = await openPage(browser, { viewport, who: "a" })
      try {
        await page.goto(`/p/${projectId}`)
        await expect(page.getByRole("heading", { name: "Tài liệu", exact: true })).toBeVisible()
        await expect(page.getByRole("link", { name: "Tài liệu mẫu E2E" })).toBeVisible()
        await expectNoHorizontalScroll(page)
        await snapshot(page, "documents", viewport.width)
      } finally {
        await ctx.close()
      }
    })

    test("trang thành viên", async ({ browser }) => {
      const { ctx, page } = await openPage(browser, { viewport, who: "a" })
      try {
        await page.goto(`/p/${projectId}/members`)
        await expect(page.getByRole("heading", { name: /^Thành viên/ })).toBeVisible()
        await expectNoHorizontalScroll(page)
        await snapshot(page, "members", viewport.width)
      } finally {
        await ctx.close()
      }
    })

    test("trang cài đặt", async ({ browser }) => {
      const { ctx, page } = await openPage(browser, { viewport, who: "a" })
      try {
        await page.goto(`/p/${projectId}/settings`)
        await expect(page.getByRole("heading", { name: "Thông tin project" })).toBeVisible()
        await expectNoHorizontalScroll(page)
        await snapshot(page, "settings", viewport.width)
      } finally {
        await ctx.close()
      }
    })

    test("trang tài khoản", async ({ browser }) => {
      const { ctx, page } = await openPage(browser, { viewport, who: "a" })
      try {
        await page.goto("/account")
        await expect(page.getByRole("heading", { name: "Tài khoản", exact: true })).toBeVisible()
        await expectNoHorizontalScroll(page)
        await snapshot(page, "account", viewport.width)
      } finally {
        await ctx.close()
      }
    })

    test("popover chuông thông báo không tràn ngang", async ({ browser }) => {
      const { ctx, page } = await openPage(browser, { viewport, who: "a" })
      try {
        await page.goto(`/p/${projectId}`)
        await expect(page.getByRole("heading", { name: "Tài liệu", exact: true })).toBeVisible()
        await page.getByRole("button", { name: /^Thông báo/ }).click()
        await expect(page.getByRole("heading", { name: "Thông báo", exact: true })).toBeVisible()
        await expectNoHorizontalScroll(page)
        await snapshot(page, "bell", viewport.width)
      } finally {
        await ctx.close()
      }
    })

    test("trang đọc Markdown", async ({ browser }) => {
      const { ctx, page } = await openPage(browser, { viewport, who: "a" })
      try {
        await page.goto(`/p/${projectId}/d/${mdId}`)
        await waitReaderReady(page, QUOTE)
        await expectNoHorizontalScroll(page)
        await snapshot(page, "reader-md", viewport.width)
      } finally {
        await ctx.close()
      }
    })

    test("trang đọc HTML", async ({ browser }) => {
      const { ctx, page } = await openPage(browser, { viewport, who: "a" })
      try {
        await page.goto(`/p/${projectId}/d/${htmlId}`)
        await waitReaderReady(page, "Đoạn mở đầu có chữ tiếng Việt")
        await expectNoHorizontalScroll(page)
        await snapshot(page, "reader-html", viewport.width)
      } finally {
        await ctx.close()
      }
    })
  })
}

test.describe("điện thoại 375px, cảm ứng", () => {
  test("comment bằng nút dưới cùng, không tràn ngang", async ({ browser }) => {
    const { ctx, page } = await openPage(browser, { viewport: { width: 375, height: 812 }, who: "a", touch: true })
    try {
      await page.goto(`/p/${projectId}/d/${mdId}`)
      await waitReaderReady(page, QUOTE)
      await selectWholeElement(page, doc(page).locator("p", { hasText: QUOTE }))
      // Trên màn nhỏ không có nút nổi, chỉ có thanh Comment cố định dưới cùng.
      await page.getByRole("button", { name: "Comment", exact: true }).tap()
      const sheet = page.getByRole("dialog")
      await sheet.getByRole("combobox", { name: "Nội dung comment" }).fill("bình luận từ điện thoại")
      await sheet.getByRole("button", { name: "Gửi comment", exact: true }).tap()
      await expect(threadWith(page, "bình luận từ điện thoại")).toBeVisible({ timeout: 15_000 })
      await expectNoHorizontalScroll(page)
    } finally {
      await ctx.close()
    }
  })
})

test.describe("bố cục đọc 1440px, cột đổi cỡ được", () => {
  test("kéo và bàn phím đổi độ rộng cột thread, không tải lại iframe", async ({ browser }) => {
    const { ctx, page } = await openPage(browser, { viewport: { width: 1440, height: 900 }, who: "a" })
    try {
      await page.goto(`/p/${projectId}/d/${mdId}`)
      await waitReaderReady(page, QUOTE)
      await expect(page.locator("#toc")).toBeVisible()

      const threads = page.locator("#threads")
      const sep = page.getByRole("separator", { name: "Đổi độ rộng khung thread" })
      const width = async () => (await threads.boundingBox())!.width
      // Đếm mọi lần iframe điều hướng lại từ lúc này: kéo cột không được làm tải lại tài liệu.
      let frameNavs = 0
      page.on("framenavigated", (f) => { if (f !== page.mainFrame()) frameNavs++ })

      // Kéo bằng chuột thật; con trỏ đi qua iframe nên bắt được lỗi iframe nuốt sự kiện.
      const drag = async (dx: number) => {
        const box = (await sep.boundingBox())!
        const x = box.x + box.width / 2
        const y = box.y + box.height / 2
        await page.mouse.move(x, y)
        await page.mouse.down()
        await page.mouse.move(x + dx, y, { steps: 20 })
        await page.mouse.up()
      }

      const w0 = await width()
      expect(Math.abs(w0 - 352), `threads ban đầu ${w0}px`).toBeLessThanOrEqual(3)
      const tocW = (await page.locator("#toc").boundingBox())!.width
      expect(Math.abs(tocW - 256), `toc ban đầu ${tocW}px`).toBeLessThanOrEqual(3)

      await drag(-120)
      const w1 = await width()
      expect(Math.abs(w1 - w0 - 120), `kéo trái 120px: ${w0}px -> ${w1}px`).toBeLessThanOrEqual(5)

      await drag(60)
      const w2 = await width()
      expect(Math.abs(w1 - w2 - 60), `kéo phải 60px: ${w1}px -> ${w2}px`).toBeLessThanOrEqual(5)

      await sep.focus()
      await page.keyboard.press("ArrowRight")
      const w3 = await width()
      expect(Math.abs(w3 - w2), `phím mũi tên: ${w2}px -> ${w3}px`).toBeGreaterThan(1)

      await drag(-700)
      const w4 = await width()
      expect(w4, `kéo quá giới hạn: ${w4}px`).toBeLessThanOrEqual(562)
      await expectNoHorizontalScroll(page)

      expect(frameNavs, "số lần iframe tải lại khi kéo").toBe(0)
    } finally {
      await ctx.close()
    }
  })
})

test.describe("sidebar", () => {
  test("1440px: có mục con của project đang mở, thu gọn được và nhớ sau khi tải lại", async ({ browser }) => {
    const { ctx, page } = await openPage(browser, { viewport: { width: 1440, height: 900 }, who: "a" })
    try {
      await page.goto(`/p/${projectId}/members`)
      await expect(page.getByRole("heading", { name: /^Thành viên/ })).toBeVisible()
      const nav = page.getByRole("navigation", { name: "Danh sách project" })
      await expect(nav.locator(`a[href="/p/${projectId}"]`).first()).toHaveAttribute("aria-current", "true")
      await expect(nav.getByRole("link", { name: "Thành viên", exact: true })).toHaveAttribute("aria-current", "page")
      await expect(nav.getByRole("link", { name: "Tài liệu", exact: true })).not.toHaveAttribute("aria-current")

      const toggle = page.getByRole("button", { name: "Thanh điều hướng" })
      await toggle.click()
      await expect(toggle).toHaveAttribute("aria-expanded", "false")
      await page.reload()
      await expect(toggle).toHaveAttribute("aria-expanded", "false")
      // Thu gọn vẫn vào được cài đặt bằng icon.
      await nav.getByRole("link", { name: "Cài đặt", exact: true }).click()
      await expect(page.getByRole("heading", { name: "Thông tin project" })).toBeVisible()
      await page.keyboard.press("Control+b")
      await expect(toggle).toHaveAttribute("aria-expanded", "true")
    } finally {
      await ctx.close()
    }
  })

  for (const width of [375, 320]) {
    test(`${width}px cảm ứng: sidebar mở thành Sheet, chọn mục thì đóng và trả focus`, async ({ browser }) => {
      const { ctx, page } = await openPage(browser, { viewport: { width, height: 812 }, who: "a", touch: true })
      try {
        await page.goto(`/p/${projectId}`)
        await expect(page.getByRole("heading", { name: "Tài liệu", exact: true })).toBeVisible()
        const nav = page.getByRole("navigation", { name: "Danh sách project" })
        await expect(nav).toBeHidden()
        const toggle = page.getByRole("button", { name: "Thanh điều hướng" })
        await toggle.tap()
        const sheet = page.getByRole("dialog", { name: "Điều hướng" })
        await expect(sheet.getByRole("button", { name: /^Tài khoản của/ })).toBeVisible()
        for (const el of await sheet.locator("a:visible, button:visible").all()) {
          const box = (await el.boundingBox())!
          expect(Math.min(box.width, box.height), `vùng chạm của ${await el.innerText()}`).toBeGreaterThanOrEqual(43.5)
        }
        await expectNoHorizontalScroll(page)
        await nav.getByRole("link", { name: "Cài đặt", exact: true }).tap()
        await expect(sheet).toBeHidden()
        await expect(page.getByRole("heading", { name: "Thông tin project" })).toBeVisible()
        await expect(toggle).toBeFocused()
        await expectNoHorizontalScroll(page)
      } finally {
        await ctx.close()
      }
    })
  }
})

test.describe("danh sách tài liệu 1440px", () => {
  test("bấm gần mép phải của hàng mở tài liệu, nút Hành động chỉ mở menu", async ({ browser }) => {
    const { ctx, page } = await openPage(browser, { viewport: { width: 1440, height: 900 }, who: "a" })
    try {
      await page.goto(`/p/${projectId}`)
      await expect(page.getByRole("heading", { name: "Tài liệu", exact: true })).toBeVisible()
      const row = page.locator("li", { has: page.locator(`a[href="/p/${projectId}/d/${mdId}"]`) })

      await row.getByRole("button", { name: /^Hành động cho/ }).click()
      await expect(page.getByRole("menu")).toBeVisible()
      await expect(page).toHaveURL(new RegExp(`/p/${projectId}$`))
      await page.keyboard.press("Escape")
      await expect(page.getByRole("menu")).toBeHidden()

      // Cách mép phải 5px: nằm trong phần đệm của hàng, ngoài nút Hành động.
      const box = (await row.boundingBox())!
      await row.click({ position: { x: box.width - 5, y: box.height / 2 } })
      await expect(page).toHaveURL(new RegExp(`/p/${projectId}/d/${mdId}$`))
    } finally {
      await ctx.close()
    }
  })
})

test.describe("thanh đọc trên điện thoại", () => {
  for (const width of [375, 320]) {
    test(`version, tải về và thread nằm cùng một hàng ở ${width}px, không cuộn ngang`, async ({ browser }) => {
      const { ctx, page } = await openPage(browser, { viewport: { width, height: 812 }, who: "a" })
      try {
        await page.goto(`/p/${projectId}/d/${mdId}`)
        await waitReaderReady(page, QUOTE)
        const controls = [
          page.getByRole("combobox", { name: "Chọn version" }),
          page.getByRole("link", { name: "Tải về file gốc" }),
          page.getByRole("button", { name: /^Thread \(/ }),
        ]
        for (const c of controls) await expect(c).toBeVisible()
        const tops = await Promise.all(controls.map(async (c) => (await c.boundingBox())!.y))
        for (const y of tops) expect(Math.abs(y - tops[0]), `vị trí y các nút: ${tops.join(", ")}`).toBeLessThanOrEqual(1)
        await expectNoHorizontalScroll(page)
      } finally {
        await ctx.close()
      }
    })
  }
})

// Khung thread trên 375px cảm ứng (B01): thao tác trong khung không được làm khung đóng.
test.describe("khung thread 375px, cảm ứng", () => {
  const MOBILE = { width: 375, height: 812 }
  const aName = () => readState().users.a.name

  // Mỗi test có tài liệu riêng để thread không trùng đoạn trích với test khác.
  async function docWithThread(body: string, withReply = false): Promise<string> {
    const api = await apiFor("a")
    const docId = (await uploadApi(api, `/api/projects/${projectId}/documents`, `khung-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.md`, "sample.md")).document!.id
    const { threadId } = await createThreadApi(api, docId, await docVersionId(api, docId), QUOTE, body)
    if (withReply) await replyApi(api, threadId, "bình luận thứ hai giữ lại")
    return docId
  }

  async function openSheet(page: Page) {
    await page.getByRole("button", { name: /^Thread \(/ }).tap()
    const sheet = page.getByRole("dialog")
    await expect(sheet).toBeVisible()
    return sheet
  }

  test("sửa comment: chạm vào ô sửa và dòng đếm ký tự không đóng khung", async ({ browser }) => {
    const docId = await docWithThread("bản gốc trên server")
    const { ctx, page } = await openPage(browser, { viewport: MOBILE, who: "a", touch: true })
    try {
      await page.goto(`/p/${projectId}/d/${docId}`)
      await waitReaderReady(page, QUOTE)
      const sheet = await openSheet(page)
      await sheet.getByRole("button", { name: `Hành động cho comment của ${aName()}` }).tap()
      await page.getByRole("menuitem", { name: "Sửa", exact: true }).tap()
      const editor = sheet.getByRole("combobox", { name: "Sửa comment" })
      await editor.tap()
      await expect(sheet).toBeVisible()
      await sheet.getByText(/\/5000/).first().tap()
      await expect(sheet).toBeVisible()
      await editor.fill("sửa trên điện thoại")
      await sheet.getByRole("button", { name: "Lưu", exact: true }).tap()
      await expect(page.getByText("Đã sửa comment")).toBeVisible()
      await expect(sheet).toBeVisible()
      await expect(sheet.getByText("sửa trên điện thoại")).toBeVisible()
    } finally {
      await ctx.close()
    }
  })

  test("xoá comment: chạm chữ trong hộp xác nhận không đóng khung, xác nhận xong comment biến mất", async ({ browser }) => {
    const docId = await docWithThread("sẽ bị xoá", true)
    const { ctx, page } = await openPage(browser, { viewport: MOBILE, who: "a", touch: true })
    try {
      await page.goto(`/p/${projectId}/d/${docId}`)
      await waitReaderReady(page, QUOTE)
      const sheet = await openSheet(page)
      // Comment đầu là của A; comment thứ hai cũng của A nên nút "..." có hai cái, lấy cái đầu.
      await sheet.getByRole("button", { name: `Hành động cho comment của ${aName()}` }).first().tap()
      await page.getByRole("menuitem", { name: "Xoá", exact: true }).tap()
      const alert = page.getByRole("alertdialog")
      await alert.getByText("Nội dung bị xoá hẳn").tap()
      await expect(alert).toBeVisible()
      await alert.getByRole("button", { name: "Xoá", exact: true }).tap()
      await expect(alert).toBeHidden()
      await expect(page.getByText("Đã xoá comment")).toBeVisible()
      await expect(sheet).toBeVisible()
      await expect(sheet.getByText("sẽ bị xoá")).toHaveCount(0)
      await expect(sheet.getByText("bình luận thứ hai giữ lại")).toBeVisible()
    } finally {
      await ctx.close()
    }
  })

  test("chạm đoạn trích, rồi ở lượt khác chạm thân comment: khung đóng và đoạn nằm trong viewport", async ({ browser }) => {
    const docId = await docWithThread("chạm để đến đoạn")
    const { ctx, page } = await openPage(browser, { viewport: MOBILE, who: "a", touch: true })
    try {
      await page.goto(`/p/${projectId}/d/${docId}`)
      await waitReaderReady(page, QUOTE)
      const para = doc(page).locator("p", { hasText: QUOTE })

      const sheet1 = await openSheet(page)
      await sheet1.getByRole("button", { name: /^Đến đoạn được comment/ }).tap()
      await expect(sheet1).toBeHidden()
      await expect(para).toBeInViewport()

      const sheet2 = await openSheet(page)
      await sheet2.getByText("chạm để đến đoạn").tap()
      await expect(sheet2).toBeHidden()
      await expect(para).toBeInViewport()
    } finally {
      await ctx.close()
    }
  })
})
