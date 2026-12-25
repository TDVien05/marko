import { mkdirSync } from "node:fs"
import { dirname } from "node:path"
import { expect, type Browser } from "@playwright/test"
import { storagePath, url, type Who } from "./env"
import { waitForLink } from "./mail"

const SUBJECT = "Đăng nhập vào Marko"

/** Đăng nhập bằng link trong mail, qua giao diện. Người mới phải nhập tên ở bước đặt tên. Lưu storageState của người đó. */
export async function loginByMail(browser: Browser, who: Who, email: string, name: string) {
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
