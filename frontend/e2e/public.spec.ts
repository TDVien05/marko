import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { expect, test, type Browser, type Page } from "@playwright/test"
import { BASE_URL, SCREENS_DIR } from "./support/env"
import { expectNoHorizontalScroll } from "./support/ui"

// Trang công khai: không cần đăng nhập nên không dùng storageState.
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 375, height: 812 },
]

async function openPublic(browser: Browser, viewport: { width: number; height: number }, reducedMotion?: "reduce") {
  const ctx = await browser.newContext({ baseURL: BASE_URL, viewport, reducedMotion })
  const page = await ctx.newPage()
  const errors: string[] = []
  let unauthorized = 0
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text())
  })
  // Khách chưa đăng nhập: /api/auth/me trả 401 là đúng, chỉ bỏ đúng số lần đó.
  page.on("response", (r) => {
    if (r.status() === 401 && new URL(r.url()).pathname === "/api/auth/me") unauthorized++
  })
  const expectNoErrors = () => {
    const extra = [...errors]
    for (let i = 0; i < unauthorized; i++) {
      const k = extra.findIndex((t) => t.includes("401"))
      if (k >= 0) extra.splice(k, 1)
    }
    expect(extra, "lỗi console").toEqual([])
  }
  return { ctx, page, expectNoErrors }
}

async function snapshot(page: Page, name: string, width: number) {
  mkdirSync(SCREENS_DIR, { recursive: true })
  await page.screenshot({ path: join(SCREENS_DIR, `${name}-${width}.png`), fullPage: true })
}

for (const viewport of VIEWPORTS) {
  test.describe(`trang công khai ${viewport.width}px`, () => {
    for (const [path, heading] of [["/", /^Marko:/], ["/privacy", "Chính sách quyền riêng tư"], ["/terms", "Điều khoản sử dụng"]] as const) {
      test(`trang công khai ${path}`, async ({ browser }) => {
        const { ctx, page, expectNoErrors } = await openPublic(browser, viewport)
        try {
          await page.goto(path)
          await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible()
          await expect(page.getByRole("link", { name: "Chính sách quyền riêng tư" }).first()).toHaveAttribute("href", "/privacy")
          expect(new URL(page.url()).pathname).toBe(path)
          await expectNoHorizontalScroll(page)
          await snapshot(page, path === "/" ? "home" : path.slice(1), viewport.width)
          expectNoErrors()
        } finally {
          await ctx.close()
        }
      })
    }

    test("trang chủ: một h1, ảnh tải xong, link neo có đích", async ({ browser }) => {
      const { ctx, page, expectNoErrors } = await openPublic(browser, viewport)
      try {
        await page.goto("/")
        await expect(page.locator("h1")).toHaveCount(1)

        // Cuộn hết trang để ảnh lazy-load bắt đầu tải, rồi chờ tất cả xong.
        const height = await page.evaluate(() => document.documentElement.scrollHeight)
        for (let y = 0; y <= height; y += 400) {
          await page.evaluate((top) => window.scrollTo(0, top), y)
        }
        await expect.poll(() => page.evaluate(() => Array.from(document.images).filter((i) => !i.complete).length), { timeout: 15_000 }).toBe(0)
        const broken = await page.evaluate(() => Array.from(document.images).filter((i) => i.naturalWidth === 0).map((i) => i.currentSrc || i.src))
        expect(broken, "ảnh lỗi").toEqual([])

        const ids = await page.locator('a[href^="/#"]').evaluateAll((as) => as.map((a) => (a.getAttribute("href") ?? "").slice(2)))
        expect(ids.length).toBeGreaterThan(0)
        const missing = await page.evaluate((list) => list.filter((id) => !document.getElementById(id)), ids)
        expect(missing, "link neo không có đích").toEqual([])
        expectNoErrors()
      } finally {
        await ctx.close()
      }
    })
  })
}

test.describe("trang chủ 1440px", () => {
  test("Tính năng cuộn tới và focus, bấm lại sau khi cuộn đi vẫn chạy", async ({ browser }) => {
    const { ctx, page, expectNoErrors } = await openPublic(browser, { width: 1440, height: 900 })
    try {
      await page.goto("/")
      const link = page.locator("header").getByRole("link", { name: "Tính năng", exact: true })
      const target = page.locator("#tinh-nang")
      const topOfTarget = () => target.evaluate((el) => Math.round(el.getBoundingClientRect().top))

      await link.click()
      await expect(target).toBeFocused()
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
      expect(await topOfTarget()).toBeGreaterThanOrEqual(0)
      expect(await topOfTarget()).toBeLessThanOrEqual(120)

      // Cuộn đi và bỏ focus để lần bấm sau chứng minh được thật, không trùng trạng thái cũ.
      await page.evaluate(() => {
        ;(document.activeElement as HTMLElement | null)?.blur()
        window.scrollTo(0, 0)
      })
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
      await expect(target).not.toBeFocused()

      await link.click()
      await expect(target).toBeFocused()
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
      expectNoErrors()
    } finally {
      await ctx.close()
    }
  })

  test("Về đầu trang đưa về scrollY 0", async ({ browser }) => {
    const { ctx, page, expectNoErrors } = await openPublic(browser, { width: 1440, height: 900 })
    try {
      await page.goto("/")
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
      await page.evaluate(() => window.scrollTo(0, 1500))
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000)
      await page.getByRole("link", { name: "Về đầu trang" }).click()
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
      expectNoErrors()
    } finally {
      await ctx.close()
    }
  })
})

test.describe("cảnh 3D ở trang chủ", () => {
  const scene = (page: Page) => page.locator('[data-art="3d"] canvas')
  const later = async (page: Page, ms: number) => {
    await page.waitForTimeout(ms)
    return page.locator("[data-art]").screenshot()
  }

  test("bút tô một lần rồi đứng yên", async ({ browser }) => {
    const { ctx, page, expectNoErrors } = await openPublic(browser, { width: 1440, height: 900 })
    try {
      // Giữ mọi khung hình tới khi chụp xong ảnh đầu, để máy chậm không tô xong trước khi kịp chụp.
      await page.addInitScript(() => {
        const raf = window.requestAnimationFrame.bind(window)
        const held: FrameRequestCallback[] = []
        window.requestAnimationFrame = (cb) => held.push(cb)
        Object.assign(window, { release: () => { window.requestAnimationFrame = raf; held.forEach(raf) } })
      })
      await page.goto("/")
      await expect(scene(page)).toBeVisible()
      const start = await later(page, 0)
      await page.evaluate(() => (window as unknown as { release: () => void }).release())
      const end = await later(page, 6000)
      expect(start.equals(end), "cảnh phải đổi trong lúc bút tô").toBe(false)
      expect(end.equals(await later(page, 700)), "tô xong phải đứng yên").toBe(true)
      expectNoErrors()
    } finally {
      await ctx.close()
    }
  })

  test("reducedMotion: hiện ngay kết quả, không chuyển động", async ({ browser }) => {
    const { ctx, page, expectNoErrors } = await openPublic(browser, { width: 1440, height: 900 }, "reduce")
    try {
      await page.goto("/")
      await expect(scene(page)).toBeVisible()
      const start = await later(page, 500)
      expect(start.equals(await later(page, 1500))).toBe(true)
      expectNoErrors()
    } finally {
      await ctx.close()
    }
  })

  test("không có WebGL thì hiện ảnh tĩnh, trang vẫn dùng được", async ({ browser }) => {
    const { ctx, page } = await openPublic(browser, { width: 1440, height: 900 })
    try {
      await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null })
      await page.goto("/")
      await expect(page.locator('[data-art="image"] img')).toBeVisible()
      await expect(page.locator("[data-art] canvas")).toHaveCount(0)
      await expect(page.getByRole("link", { name: "Bắt đầu với Marko" }).first()).toBeVisible()
    } finally {
      await ctx.close()
    }
  })
})

for (const width of [320, 768, 1024, 1920]) {
  test.describe(`không cuộn ngang ${width}px`, () => {
    for (const path of ["/", "/privacy", "/login"]) {
      test(`trang ${path}`, async ({ browser }) => {
        const { ctx, page, expectNoErrors } = await openPublic(browser, { width, height: 900 })
        try {
          await page.goto(path)
          // /login cũng có h1 thật (AuthLayout), tìm theo role như các trang khác.
          await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible()
          await expectNoHorizontalScroll(page)
          expectNoErrors()
        } finally {
          await ctx.close()
        }
      })
    }
  })
}

test.describe("trang đăng nhập 1440px", () => {
  test("gửi trống: báo lỗi, focus ô email, gõ vào thì lỗi biến mất", async ({ browser }) => {
    const { ctx, page, expectNoErrors } = await openPublic(browser, { width: 1440, height: 900 })
    try {
      await page.goto("/login")
      const email = page.getByLabel("Email", { exact: true })
      await page.getByRole("button", { name: "Gửi link đăng nhập", exact: true }).click()
      await expect(page.getByText("Hãy nhập email của bạn.")).toBeVisible()
      await expect(email).toBeFocused()
      await expect(email).toHaveAttribute("aria-invalid", "true")

      await email.fill("a")
      await expect(page.getByText("Hãy nhập email của bạn.")).toBeHidden()
      await expect(email).not.toHaveAttribute("aria-invalid", "true")
      expectNoErrors()
    } finally {
      await ctx.close()
    }
  })
})

test.describe("mục lục trang pháp lý 1440px", () => {
  test("/privacy: bấm mục 3 thì mục đó được focus và nằm trong viewport", async ({ browser }) => {
    const { ctx, page, expectNoErrors } = await openPublic(browser, { width: 1440, height: 900 })
    try {
      await page.goto("/privacy")
      await expect(page.getByRole("heading", { level: 1, name: "Chính sách quyền riêng tư" })).toBeVisible()
      const toc = page.getByRole("navigation", { name: "Mục lục" })
      await toc.getByRole("link", { name: /^3\./ }).click()
      await expect(page.locator("#muc-3")).toBeFocused()
      await expect(page.locator("#muc-3")).toBeInViewport()
      expectNoErrors()
    } finally {
      await ctx.close()
    }
  })
})

test.describe("trang chủ 375px", () => {
  test("menu mở, Escape đóng và trả focus, link đóng menu và focus mục đích", async ({ browser }) => {
    const { ctx, page, expectNoErrors } = await openPublic(browser, { width: 375, height: 812 })
    try {
      await page.goto("/")
      const open = page.getByRole("button", { name: "Mở menu", exact: true })
      const nav = page.locator("#menu-phone")

      await open.click()
      // Sheet là dialog modal: khi mở thì nút mở ẩn đi, chỉ còn nút đóng.
      await expect(page.getByRole("dialog")).toBeVisible()
      await expect(page.getByRole("button", { name: "Đóng menu", exact: true })).toBeVisible()
      await expect(nav).toBeVisible()

      await page.keyboard.press("Escape")
      await expect(nav).toBeHidden()
      await expect(page.getByRole("button", { name: "Mở menu", exact: true })).toBeFocused()
      await expect(page.getByRole("button", { name: "Mở menu", exact: true })).toHaveAttribute("aria-expanded", "false")

      await page.getByRole("button", { name: "Mở menu", exact: true }).click()
      await nav.getByRole("link", { name: "Dành cho quản trị viên", exact: true }).click()
      await expect(nav).toBeHidden()
      await expect(page.locator("#quan-tri")).toBeFocused()
      expectNoErrors()
    } finally {
      await ctx.close()
    }
  })

  test("link header, footer và mọi nút cao ít nhất 44px", async ({ browser }) => {
    const { ctx, page, expectNoErrors } = await openPublic(browser, { width: 375, height: 812 })
    try {
      await page.goto("/")
      await expect(page.locator("h1")).toHaveCount(1)
      const small = await page.locator("header a:visible, footer a:visible, button:visible").evaluateAll((els) =>
        els
          .filter((el) => !el.classList.contains("sr-only"))
          .map((el) => ({ text: (el.textContent ?? el.getAttribute("aria-label") ?? "").trim(), h: Math.round(el.getBoundingClientRect().height) }))
          .filter((x) => x.h < 44),
      )
      expect(small, "phần tử thấp hơn 44px").toEqual([])
      expectNoErrors()
    } finally {
      await ctx.close()
    }
  })
})
