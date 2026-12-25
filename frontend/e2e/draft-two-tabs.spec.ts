import { expect, test, type Browser, type BrowserContext } from "@playwright/test"
import { apiFor, createProject, createThreadApi, docVersionId, threadsOf, uploadApi } from "./support/api"
import { BASE_URL, recordProject, storagePath } from "./support/env"
import { waitReaderReady } from "./support/ui"

// B47: hai tab cùng một người dùng dùng chung bản nháp trong localStorage. Gửi ở tab này rồi gửi nội dung khác ở tab kia
// thì cả hai comment phải được lưu, không được coi lần thứ hai là gửi lại.
const QUOTE = "Đoạn văn này sẽ được góp ý trong bài kiểm thử E2E."

let projectId = ""

test.beforeAll(async () => {
  const api = await apiFor("a")
  const name = `E2E hai tab ${Date.now().toString(36)}`
  projectId = (await createProject(api, name)).id
  recordProject(projectId, name)
})

async function ctxAsA(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ baseURL: BASE_URL, storageState: storagePath("a") })
}

async function freshDoc(body: string): Promise<{ docId: string; threadId: string }> {
  const api = await apiFor("a")
  const docId = (await uploadApi(api, `/api/projects/${projectId}/documents`, `hai-tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.md`, "sample.md")).document!.id
  const { threadId } = await createThreadApi(api, docId, await docVersionId(api, docId), QUOTE, body)
  return { docId, threadId }
}

test("trả lời: nháp dùng chung giữa hai tab, cả hai trả lời đều được lưu", async ({ browser }) => {
  const { docId, threadId } = await freshDoc("gốc để trả lời từ hai tab")
  const ctx = await ctxAsA(browser)
  try {
    // Tab 1 có nháp trả lời chưa gửi.
    const page1 = await ctx.newPage()
    await page1.goto(`/p/${projectId}/d/${docId}`)
    await waitReaderReady(page1, QUOTE)
    let card = page1.locator(`#thread-${threadId}`)
    await card.getByRole("button", { name: "Trả lời", exact: true }).click()
    await card.getByRole("combobox", { name: "Trả lời" }).fill("Nội dung đang gõ dở")

    // Tab 2 mở cùng tài liệu, thấy nháp và gửi nội dung thứ nhất.
    const page2 = await ctx.newPage()
    await page2.goto(`/p/${projectId}/d/${docId}`)
    await waitReaderReady(page2, QUOTE)
    card = page2.locator(`#thread-${threadId}`)
    await expect(card.getByRole("combobox", { name: "Trả lời" })).toHaveValue("Nội dung đang gõ dở")
    await card.getByRole("combobox", { name: "Trả lời" }).fill("Nội dung một")
    await card.getByRole("button", { name: "Trả lời", exact: true }).click()
    await expect(page2.getByText("Đã gửi trả lời")).toBeVisible()

    // Tab 1 đổi nội dung rồi gửi: không được bị coi là gửi lại lần ở tab 2.
    card = page1.locator(`#thread-${threadId}`)
    await card.getByRole("combobox", { name: "Trả lời" }).fill("Nội dung hai")
    await card.getByRole("button", { name: "Trả lời", exact: true }).click()
    await expect(page1.getByText("Đã gửi trả lời")).toBeVisible()

    const api = await apiFor("a")
    const thread = (await threadsOf(api, docId)).threads.find((t) => t.id === threadId)!
    const bodies = thread.comments.map((c) => c.body)
    expect(bodies).toHaveLength(3)
    expect(bodies).toEqual(expect.arrayContaining(["Nội dung một", "Nội dung hai"]))
  } finally {
    await ctx.close()
  }
})

test("comment cả tài liệu: nháp dùng chung giữa hai tab, cả hai comment đều được lưu", async ({ browser }) => {
  const { docId } = await freshDoc("gốc để kiểm tra comment cả tài liệu")
  const ctx = await ctxAsA(browser)
  try {
    const page1 = await ctx.newPage()
    await page1.goto(`/p/${projectId}/d/${docId}`)
    await waitReaderReady(page1, QUOTE)
    await page1.getByRole("button", { name: "Comment cho cả tài liệu" }).click()
    const region1 = page1.getByRole("region", { name: "Comment mới" })
    await region1.getByRole("combobox", { name: "Nội dung comment" }).fill("Comment cả tài liệu, đang gõ")

    const page2 = await ctx.newPage()
    await page2.goto(`/p/${projectId}/d/${docId}`)
    await waitReaderReady(page2, QUOTE)
    const region2 = page2.getByRole("region", { name: "Comment mới" })
    await expect(region2.getByRole("combobox", { name: "Nội dung comment" })).toHaveValue("Comment cả tài liệu, đang gõ")
    await region2.getByRole("combobox", { name: "Nội dung comment" }).fill("Comment cả tài liệu một")
    await region2.getByRole("button", { name: "Gửi comment", exact: true }).click()
    await expect(page2.getByText("Đã gửi comment")).toBeVisible()

    await region1.getByRole("combobox", { name: "Nội dung comment" }).fill("Comment cả tài liệu hai")
    await region1.getByRole("button", { name: "Gửi comment", exact: true }).click()
    await expect(page1.getByText("Đã gửi comment")).toBeVisible()

    const api = await apiFor("a")
    const whole = (await threadsOf(api, docId)).threads.filter((t) => t.anchor === null)
    const bodies = whole.flatMap((t) => t.comments.map((c) => c.body))
    expect(bodies).toEqual(expect.arrayContaining(["Comment cả tài liệu một", "Comment cả tài liệu hai"]))
  } finally {
    await ctx.close()
  }
})
