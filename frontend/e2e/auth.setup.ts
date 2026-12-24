import { mkdirSync } from "node:fs"
import { dirname } from "node:path"
import { expect, test as setup, type Browser } from "@playwright/test"
import { createState, readState, storagePath, url, type Who } from "./support/env"
import { waitForLink } from "./support/mail"

const SUBJECT = "Đăng nhập vào Marko"

/** Đăng nhập bằng link trong mail, qua giao diện. Người mới phải nhập tên ở bước đặt tên. */
async function loginByMail(browser: Browser, who: Who, email: string, name: string) {
  const ctx = await browser.newContext({ baseURL: url("/") })
  const page = await ctx.newPage()
  await page.goto("/login")
  await page.getByLabel("Email", { exact: true }).fill(email)
  await page.getByRole("button", { name: "Gửi link đăng nhập" }).click()
  await expect(page.getByText("Kiểm tra email của bạn")).toBeVisible()

  const token = await waitForLink(email, SUBJECT, /\/auth\/verify\?token=([A-Za-z0-9_-]+)/)
  await page.goto(`/auth/verify?token=${token}`)
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click()
  // Lần đầu: server trả NAME_REQUIRED, form hiện ô tên. Token chưa bị dùng nên gửi lại được.
  await expect(page.getByLabel("Tên hiển thị")).toBeVisible()
  await page.getByLabel("Tên hiển thị").fill(name)
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click()
  await page.waitForURL((u) => u.pathname === "/")
  await expect(page.getByRole("button", { name: `Tài khoản của ${name}` })).toBeVisible()

  mkdirSync(dirname(storagePath(who)), { recursive: true })
  await ctx.storageState({ path: storagePath(who) })
  await ctx.close()
}

// Ba lần đăng nhập, mỗi người một lần. Các test sau dùng storageState, không đăng nhập lại.
setup("A đăng nhập qua link email, có bước đặt tên", async ({ browser }) => {
  const state = createState()
  await loginByMail(browser, "a", state.users.a.email, state.users.a.name)
})

setup("B đăng nhập qua link email", async ({ browser }) => {
  const s = readState()
  await loginByMail(browser, "b", s.users.b.email, s.users.b.name)
})

setup("C đăng nhập qua link email", async ({ browser }) => {
  const s = readState()
  await loginByMail(browser, "c", s.users.c.email, s.users.c.name)
})
