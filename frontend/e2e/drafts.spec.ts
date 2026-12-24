import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test"
import { addMember, apiFor, createProject, createThreadApi, docVersionId, editCommentApi, threadsOf, uploadApi } from "./support/api"
import { BASE_URL, readState, recordProject, storagePath } from "./support/env"
import { waitReaderReady } from "./support/ui"

// Sửa comment dở (B02): bản nháp nằm trong trình duyệt, nên sống qua đổi trang, tải lại và mở tab khác.
const QUOTE = "Đoạn văn này sẽ được góp ý trong bài kiểm thử E2E."
const A_NAME = () => readState().users.a.name

let projectId = ""

test.beforeAll(async () => {
  const api = await apiFor("a")
  const name = `E2E nháp sửa ${Date.now().toString(36)}`
  projectId = (await createProject(api, name)).id
  recordProject(projectId, name)
  await addMember(projectId, "c", readState().users.c.email)
})

async function ctxAsA(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ baseURL: BASE_URL, storageState: storagePath("a") })
}

// Mỗi test một tài liệu và một thread của A, để nháp không lẫn giữa các test.
async function threadDoc(body: string): Promise<{ docId: string; threadId: string; commentId: string }> {
  const api = await apiFor("a")
  const docId = (await uploadApi(api, `/api/projects/${projectId}/documents`, `nháp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.md`, "sample.md")).document!.id
  const { threadId, commentId } = await createThreadApi(api, docId, await docVersionId(api, docId), QUOTE, body)
  return { docId, threadId, commentId }
}

async function startEdit(page: Page, threadId: string) {
  const card = page.locator(`#thread-${threadId}`)
  await card.getByRole("button", { name: `Hành động cho comment của ${A_NAME()}` }).click()
  await page.getByRole("menuitem", { name: "Sửa", exact: true }).click()
  return card
}

test("sửa dở còn nguyên khi đổi trang và khi mở tab khác", async ({ browser }) => {
  const { docId, threadId } = await threadDoc("gốc để sửa dở")
  const ctx = await ctxAsA(browser)
  try {
    const readerUrl = `/p/${projectId}/d/${docId}`
    const page = await ctx.newPage()
    await page.goto(readerUrl)
    await waitReaderReady(page, QUOTE)
    const card = await startEdit(page, threadId)
    await card.getByRole("combobox", { name: "Sửa comment" }).fill("nháp dở đang gõ")

    await page.goto("/")
    await expect(page.getByRole("heading", { name: "Project", exact: true })).toBeVisible()

    const tab2 = await ctx.newPage()
    await tab2.goto(readerUrl)
    await waitReaderReady(tab2, QUOTE)
    const editor2 = tab2.locator(`#thread-${threadId}`).getByRole("combobox", { name: "Sửa comment" })
    await expect(editor2).toHaveValue("nháp dở đang gõ")
    await expect(editor2).not.toBeFocused()
  } finally {
    await ctx.close()
  }
})

test("sửa dở trên 375px: đóng rồi mở khung và tải lại trang vẫn còn nội dung", async ({ browser }) => {
  const { docId } = await threadDoc("gốc trên điện thoại")
  const ctx = await browser.newContext({ baseURL: BASE_URL, storageState: storagePath("a"), viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true })
  try {
    const page = await ctx.newPage()
    await page.goto(`/p/${projectId}/d/${docId}`)
    await waitReaderReady(page, QUOTE)
    const openSheet = async () => {
      await page.getByRole("button", { name: /^Thread \(/ }).tap()
      const sheet = page.getByRole("dialog")
      await expect(sheet).toBeVisible()
      return sheet
    }
    let sheet = await openSheet()
    await sheet.getByRole("button", { name: `Hành động cho comment của ${A_NAME()}` }).tap()
    await page.getByRole("menuitem", { name: "Sửa", exact: true }).tap()
    await sheet.getByRole("combobox", { name: "Sửa comment" }).fill("nháp trên điện thoại")
    await sheet.getByRole("button", { name: "Đóng", exact: true }).tap()
    await expect(sheet).toBeHidden()

    sheet = await openSheet()
    await expect(sheet.getByRole("combobox", { name: "Sửa comment" })).toHaveValue("nháp trên điện thoại")

    await page.reload()
    await waitReaderReady(page, QUOTE)
    sheet = await openSheet()
    await expect(sheet.getByRole("combobox", { name: "Sửa comment" })).toHaveValue("nháp trên điện thoại")
  } finally {
    await ctx.close()
  }
})

test("Huỷ rồi tải lại: không mở ô sửa; Lưu rồi tải lại: không mở ô sửa", async ({ browser }) => {
  const ctx = await ctxAsA(browser)
  try {
    const cancel = await threadDoc("gốc sẽ huỷ")
    const page = await ctx.newPage()
    await page.goto(`/p/${projectId}/d/${cancel.docId}`)
    await waitReaderReady(page, QUOTE)
    let card = await startEdit(page, cancel.threadId)
    await card.getByRole("combobox", { name: "Sửa comment" }).fill("nháp bị bỏ")
    await card.getByRole("button", { name: "Huỷ", exact: true }).click()
    await page.reload()
    await waitReaderReady(page, QUOTE)
    card = page.locator(`#thread-${cancel.threadId}`)
    await expect(card.getByRole("combobox", { name: "Sửa comment" })).toHaveCount(0)
    await expect(card).toContainText("gốc sẽ huỷ")

    const save = await threadDoc("gốc sẽ lưu")
    await page.goto(`/p/${projectId}/d/${save.docId}`)
    await waitReaderReady(page, QUOTE)
    card = await startEdit(page, save.threadId)
    await card.getByRole("combobox", { name: "Sửa comment" }).fill("đã lưu xong")
    await card.getByRole("button", { name: "Lưu", exact: true }).click()
    await expect(page.getByText("Đã sửa comment")).toBeVisible()
    await page.reload()
    await waitReaderReady(page, QUOTE)
    card = page.locator(`#thread-${save.threadId}`)
    await expect(card.getByRole("combobox", { name: "Sửa comment" })).toHaveCount(0)
    await expect(card).toContainText("đã lưu xong")
  } finally {
    await ctx.close()
  }
})

test("bấm Sửa khi không có nháp: ô có nội dung mới nhất, lưu xong mention vẫn còn", async ({ browser }) => {
  const s = readState()
  const api = await apiFor("a")
  const cId = ((await (await (await apiFor("c")).get("/api/auth/me")).json()) as { id: string }).id
  const { docId, threadId, commentId } = await threadDoc("gốc chưa có mention")
  const body = `Xem giúp @${s.users.c.name} nhé`
  await editCommentApi(api, commentId, body, [cId])

  const ctx = await ctxAsA(browser)
  try {
    const page = await ctx.newPage()
    await page.goto(`/p/${projectId}/d/${docId}`)
    await waitReaderReady(page, QUOTE)
    const card = await startEdit(page, threadId)
    await expect(card.getByRole("combobox", { name: "Sửa comment" })).toHaveValue(body)
    await card.getByRole("button", { name: "Lưu", exact: true }).click()
    await expect(page.getByText("Đã sửa comment")).toBeVisible()

    const saved = (await threadsOf(api, docId)).threads.find((x) => x.id === threadId)!.comments[0]
    expect(saved.body).toBe(body)
    expect(saved.mentions.map((m) => m.id)).toContain(cId)
  } finally {
    await ctx.close()
  }
})
