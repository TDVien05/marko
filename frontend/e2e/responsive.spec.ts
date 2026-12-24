import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { expect, test, type Browser, type Page } from "@playwright/test"
import { apiFor, createProject, uploadApi } from "./support/api"
import { BASE_URL, SCREENS_DIR, recordProject, storagePath, type Who } from "./support/env"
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

    for (const [path, heading] of [["/", /^Marko:/], ["/privacy", "Chính sách quyền riêng tư"], ["/terms", "Điều khoản sử dụng"]] as const) {
      test(`trang công khai ${path}`, async ({ browser }) => {
        const { ctx, page } = await openPage(browser, { viewport })
        try {
          await page.goto(path)
          await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible()
          await expect(page.getByRole("link", { name: "Chính sách quyền riêng tư" }).first()).toHaveAttribute("href", "/privacy")
          expect(new URL(page.url()).pathname).toBe(path)
          await expectNoHorizontalScroll(page)
          await snapshot(page, path === "/" ? "home" : path.slice(1), viewport.width)
        } finally {
          await ctx.close()
        }
      })
    }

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
