import { expect, test } from "@playwright/test"
import { apiFor, createProject, inviteApi } from "./support/api"
import { BASE_URL, readState, recordProject, storagePath } from "./support/env"
import { waitForLink } from "./support/mail"
import { expectNoHorizontalScroll } from "./support/ui"

// B44: link mời luôn cho chọn; admin thấy trạng thái đổi mà không tải lại trang.
for (const width of [1440, 375]) {
  test(`lời mời ${width}px: admin mở link thì báo sai tài khoản; B từ chối, được gửi lại rồi tham gia`, async ({ browser }) => {
    test.setTimeout(120_000)
    const { email } = readState().users.b
    const name = `E2E từ chối ${width} ${Date.now().toString(36)}`
    const api = await apiFor("a")
    const { id } = await createProject(api, name)
    recordProject(id, name)
    await inviteApi(api, id, email)
    const token = await waitForLink(email, name, /\/invite\/([A-Za-z0-9_-]+)/)

    const viewport = { width, height: 850 }
    const ctxA = await browser.newContext({ baseURL: BASE_URL, storageState: storagePath("a"), viewport })
    const ctxB = await browser.newContext({ baseURL: BASE_URL, storageState: storagePath("b"), viewport })
    try {
      // Admin mở link của B: không vào thẳng project, lời mời vẫn chờ.
      const link = await ctxA.newPage()
      await link.goto(`/invite/${token}`)
      await expect(link.getByText("Sai tài khoản")).toBeVisible()
      await link.close()

      const members = await ctxA.newPage()
      await members.goto(`/p/${id}/members`)
      const row = members.getByRole("row").filter({ hasText: email })
      await expect(row.getByText("Đang chờ").filter({ visible: true })).toBeVisible()

      const b = await ctxB.newPage()
      await b.goto(`/invite/${token}`)
      await expect(b.getByRole("button", { name: "Tham gia", exact: true })).toBeVisible()
      await expectNoHorizontalScroll(b)
      await b.getByRole("button", { name: "Từ chối", exact: true }).click()
      await expect(b.getByText("Đã từ chối lời mời")).toBeVisible()

      // Trang của admin tự cập nhật.
      await expect(row.getByText("Đã từ chối").filter({ visible: true })).toBeVisible({ timeout: 40_000 })
      await row.getByRole("button", { name: /Gửi lại/ }).click()
      await expect(row.getByText("Đang chờ").filter({ visible: true })).toBeVisible()

      await b.goto("/")
      const mine = b.getByRole("region", { name: "Lời mời vào project" }).getByRole("listitem").filter({ hasText: name })
      await expect(mine.getByRole("button", { name: /Từ chối/ })).toBeVisible()
      await expectNoHorizontalScroll(b)
      await mine.getByRole("button", { name: "Tham gia" }).click()
      await b.waitForURL(new RegExp(`/p/${id}$`))
      await expect(row.getByRole("button", { name: /Gửi lại/ })).toHaveCount(0, { timeout: 40_000 })
      await expect(members.getByRole("heading", { name: "Thành viên (2)" })).toBeVisible({ timeout: 40_000 })
    } finally {
      await ctxA.close()
      await ctxB.close()
    }
  })
}
