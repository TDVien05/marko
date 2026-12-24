import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test"
import { addMember, apiFor, createProject } from "./support/api"
import { BASE_URL, ORIGIN, readState, recordProject, storagePath } from "./support/env"
import { expectNoHorizontalScroll, waitReaderReady } from "./support/ui"

// Ảnh tương đối trong tài liệu (B12). Mỗi test có project riêng, teardown xoá theo danh sách đã ghi.
// PNG 1x1 hợp lệ để trình duyệt giải mã được, nên naturalWidth > 0 là kiểm chứng thật.
const PIXEL = { name: "", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64") }
const png = (name: string) => ({ ...PIXEL, name })
const md = (title: string, body: string, name = `${title}.md`) => ({ name, mimeType: "text/markdown", buffer: Buffer.from(`# ${title}\n\n${body}\n`) })

const openedContexts: BrowserContext[] = []

async function contextFor(browser: Browser, who: "a" | "b"): Promise<BrowserContext> {
  const ctx = await browser.newContext({ baseURL: BASE_URL, storageState: storagePath(who) })
  openedContexts.push(ctx)
  return ctx
}

async function newProject(name: string): Promise<{ id: string; name: string }> {
  const api = await apiFor("a")
  try {
    const p = await createProject(api, name)
    recordProject(p.id, p.name)
    return p
  } finally {
    await api.dispose()
  }
}

async function openProject(page: Page, projectId: string) {
  await page.goto(`/p/${projectId}`)
}

test.describe("ảnh trong tài liệu", () => {
  test.afterAll(async () => {
    for (const ctx of openedContexts) await ctx.close()
  })

  test("thả .md cùng PNG: thành viên mở tài liệu thấy ảnh đã tải xong", async ({ browser }) => {
    const { runId, users } = readState()
    const project = await newProject(`E2E ảnh ${runId}`)
    await addMember(project.id, "b", users.b.email)

    const pageA = await (await contextFor(browser, "a")).newPage()
    await openProject(pageA, project.id)
    await pageA.getByLabel("Chọn file tài liệu").setInputFiles([
      md("Tài liệu có ảnh E2E", "Hình minh hoạ bên dưới: ![Hình vuông](hinh.png)"),
      png("hinh.png"),
    ])
    const link = pageA.getByRole("link", { name: "Tài liệu có ảnh E2E" })
    await expect(link).toBeVisible({ timeout: 20_000 })
    await expect(pageA.getByText(/ảnh chưa có/)).toHaveCount(0)
    const docId = (await link.getAttribute("href"))!.split("/d/")[1]

    const pageB = await (await contextFor(browser, "b")).newPage()
    await pageB.goto(`/p/${project.id}/d/${docId}`)
    const frame = await waitReaderReady(pageB, "Hình minh hoạ bên dưới")
    const img = frame.locator("img").first()
    await expect(img).toHaveAttribute("src", /^data:image\/png;base64,/)
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 15_000 }).toBeGreaterThan(0)
  })

  test("thả thiếu ảnh: cảnh báo có nút Thêm ảnh, chọn ảnh xong thì cảnh báo biến mất", async ({ browser }) => {
    const { runId } = readState()
    const project = await newProject(`E2E thiếu ảnh ${runId}`)
    const page = await (await contextFor(browser, "a")).newPage()
    await openProject(page, project.id)

    await page.getByLabel("Chọn file tài liệu").setInputFiles(md("Thiếu ảnh E2E", "Một ảnh: ![x](thieu.png)"))
    await expect(page.getByText("1 ảnh chưa có: thieu.png")).toBeVisible({ timeout: 20_000 })

    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.getByRole("button", { name: "Thêm ảnh", exact: true }).click(),
    ])
    await chooser.setFiles(png("thieu.png"))
    await expect(page.getByText("Đã lưu 1 ảnh")).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText("1 ảnh chưa có")).toHaveCount(0)
  })

  test("ảnh không khớp tài liệu nào thì báo đúng tên ảnh", async ({ browser }) => {
    const { runId } = readState()
    const project = await newProject(`E2E ảnh lạ ${runId}`)
    const page = await (await contextFor(browser, "a")).newPage()
    await openProject(page, project.id)

    await page.getByLabel("Chọn file tài liệu").setInputFiles([
      md("Ảnh lạ E2E", "Chỉ dùng ![x](co.png)"),
      png("khong-khop.png"),
    ])
    await expect(page.getByText("Ảnh không khớp tài liệu nào: khong-khop.png.")).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText("1 ảnh chưa có: co.png")).toBeVisible()
  })

  test.describe("điện thoại 375px", () => {
    test.use({ viewport: { width: 375, height: 812 } })

    test("menu Thêm ảnh mở được, nút đủ cao và không cuộn ngang", async ({ browser }) => {
      const { runId } = readState()
      const project = await newProject(`E2E điện thoại ${runId}`)
      const api = await apiFor("a")
      try {
        const res = await api.post(`/api/projects/${project.id}/documents`, {
          headers: { Origin: ORIGIN },
          multipart: { file: md("Ảnh trên điện thoại E2E", "Ảnh: ![x](dt.png)") },
        })
        expect(res.status()).toBe(201)
      } finally {
        await api.dispose()
      }

      const page = await (await contextFor(browser, "a")).newPage()
      await openProject(page, project.id)
      await page.getByRole("button", { name: "Hành động cho Ảnh trên điện thoại E2E" }).click()
      await page.getByRole("menuitem", { name: "Thêm ảnh", exact: true }).click()
      const dialog = page.getByRole("dialog", { name: "Thêm ảnh" })
      await expect(dialog.getByText("1 ảnh chưa có: dt.png")).toBeVisible({ timeout: 15_000 })

      const choose = dialog.getByRole("button", { name: "Chọn ảnh", exact: true })
      await expect(choose).toBeVisible()
      // Đo chiều cao layout, không đo hộp hiển thị: dialog đang chạy hiệu ứng phóng to nên boundingBox lệch.
      await expect.poll(() => choose.evaluate((el) => parseFloat(getComputedStyle(el).height))).toBeGreaterThanOrEqual(44)
      await expectNoHorizontalScroll(page)

      const [chooser] = await Promise.all([page.waitForEvent("filechooser"), choose.click()])
      await chooser.setFiles(png("dt.png"))
      await expect(dialog.getByText("Không thiếu ảnh nào.")).toBeVisible({ timeout: 15_000 })
    })
  })
})
