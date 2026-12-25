import { test as setup } from "@playwright/test"
import { createState, readState } from "./support/env"
import { loginByMail } from "./support/login"

// Bốn lần đăng nhập, mỗi người một lần. Các test sau dùng storageState, không đăng nhập lại.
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

setup("D đăng nhập qua link email (dùng cho test xoá tài khoản)", async ({ browser }) => {
  const s = readState()
  await loginByMail(browser, "d", s.users.d.email, s.users.d.name)
})
