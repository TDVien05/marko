import { expect, test, type Page } from "@playwright/test"
import { apiFor, createProject, inviteApi } from "./support/api"
import { BASE_URL, recordProject, storagePath } from "./support/env"

// Gửi lại lời mời (B03): báo lỗi khi server báo sendFailed, báo thành công khi không lỗi.
let projectId = ""

test.beforeAll(async () => {
  const api = await apiFor("a")
  const name = `E2E mời lại ${Date.now().toString(36)}`
  projectId = (await createProject(api, name)).id
  recordProject(projectId, name)
})

async function pendingInvite(): Promise<string> {
  const email = `e2e-moi-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}@marko-e2e.test`
  await inviteApi(await apiFor("a"), projectId, email)
  return email
}

// Giữ phản hồi thật của server, chỉ đổi cờ sendFailed (email tới Mailpit không báo lỗi được).
async function forceSendFailed(page: Page, sendFailed: boolean) {
  await page.route("**/api/invitations/*/resend", async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, json: { ...((await res.json()) as object), sendFailed } })
  })
}

test("gửi lại lỗi: báo lỗi, không báo đã gửi", async ({ browser }) => {
  const email = await pendingInvite()
  const ctx = await browser.newContext({ baseURL: BASE_URL, storageState: storagePath("a") })
  try {
    const page = await ctx.newPage()
    await forceSendFailed(page, true)
    await page.goto(`/p/${projectId}/members`)
    await page.getByRole("button", { name: `Gửi lại tới ${email}` }).click()
    await expect(page.getByText(`Chưa gửi được email tới ${email}`)).toBeVisible()
    await expect(page.getByText("Đã gửi lại lời mời")).toHaveCount(0)
  } finally {
    await ctx.close()
  }
})

test("gửi lại thành công: báo đã gửi, không báo lỗi", async ({ browser }) => {
  const email = await pendingInvite()
  const ctx = await browser.newContext({ baseURL: BASE_URL, storageState: storagePath("a") })
  try {
    const page = await ctx.newPage()
    await forceSendFailed(page, false)
    await page.goto(`/p/${projectId}/members`)
    await page.getByRole("button", { name: `Gửi lại tới ${email}` }).click()
    await expect(page.getByText(`Đã gửi lại lời mời tới ${email}`)).toBeVisible()
    await expect(page.getByText("Chưa gửi được email")).toHaveCount(0)
  } finally {
    await ctx.close()
  }
})
