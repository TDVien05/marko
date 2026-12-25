import { expect, test, type Browser, type BrowserContext } from "@playwright/test"
import { addMember, apiFor, createProject, createThreadApi, docVersionId, threadsOf, uploadApi } from "./support/api"
import { BASE_URL, readState, recordProject, storagePath } from "./support/env"
import { threadWith, waitReaderReady } from "./support/ui"

// Chữ đang gõ không bị mất: trong lúc gửi trả lời, và khi server đổi dữ liệu project lúc đang gõ mô tả (B38).
const QUOTE = "Đoạn văn này sẽ được góp ý trong bài kiểm thử E2E."
const rnd = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

let projectId = ""

test.beforeAll(async () => {
  const api = await apiFor("a")
  const name = `E2E gõ dở ${rnd()}`
  projectId = (await createProject(api, name)).id
  recordProject(projectId, name)
  await addMember(projectId, "b", readState().users.b.email)
})

async function ctxAsA(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ baseURL: BASE_URL, storageState: storagePath("a") })
}

test("trả lời: gõ thêm lúc đang gửi không làm đổi chữ trong ô, comment lưu đúng bản đã gửi", async ({ browser }) => {
  const api = await apiFor("a")
  const docId = (await uploadApi(api, `/api/projects/${projectId}/documents`, `trả-lời-${rnd()}.md`, "sample.md")).document!.id
  const marker = `Gốc để trả lời ${rnd()}`
  const { threadId } = await createThreadApi(api, docId, await docVersionId(api, docId), QUOTE, marker)

  // Trì hoãn mọi POST trả lời 1 giây để có khoảng thời gian gõ thêm khi đang gửi.
  const sent = "Trả lời đã gửi"
  const ctx = await ctxAsA(browser)
  try {
    const page = await ctx.newPage()
    await page.route("**/api/threads/*/comments", async (route) => {
      if (route.request().method() !== "POST") return route.continue()
      await new Promise((r) => setTimeout(r, 1000))
      await route.continue()
    })
    await page.goto(`/p/${projectId}/d/${docId}`)
    await waitReaderReady(page, QUOTE)

    const card = threadWith(page, marker)
    await card.getByRole("button", { name: "Trả lời", exact: true }).click()
    const ta = card.getByRole("combobox", { name: "Trả lời" })
    await ta.pressSequentially(sent)
    await page.keyboard.press("Control+Enter")
    await expect(ta).toHaveAttribute("readonly", "")
    // Ô đang khoá nhưng vẫn có focus, nên phím gõ thật sự đến ô; chữ không được ghi vào.
    await expect(ta).toBeFocused()
    await page.keyboard.type(" thêm lúc đang gửi")
    await expect(ta).toHaveValue(sent)

    await expect(page.getByText("Đã gửi trả lời", { exact: true })).toBeVisible()
    const t = (await threadsOf(api, docId)).threads.find((x) => x.id === threadId)!
    expect(t.comments.map((c) => c.body)).toEqual([marker, sent])
  } finally {
    await ctx.close()
  }
})

test("cài đặt: đang gõ mô tả, người khác comment, quay lại tab tải lại dữ liệu: chữ còn nguyên", async ({ browser }) => {
  const api = await apiFor("a")
  const docId = (await uploadApi(api, `/api/projects/${projectId}/documents`, `cài-đặt-${rnd()}.md`, "sample.md")).document!.id
  const versionId = await docVersionId(api, docId)

  const ctx = await ctxAsA(browser)
  try {
    const page = await ctx.newPage()
    await page.goto(`/p/${projectId}/settings`)
    const desc = page.getByLabel("Mô tả", { exact: true })
    await expect(desc).toBeVisible()
    const typed = `Mô tả đang gõ dở ${rnd()}`
    await desc.click()
    await desc.pressSequentially(typed)

    // updatedAt khi trang đã tải. Người khác comment sẽ đổi nó trên server.
    const projectUrl = `/api/projects/${projectId}`
    const before = (await (await api.get(projectUrl)).json()) as { updatedAt: string }
    const apiB = await apiFor("b")
    await createThreadApi(apiB, docId, versionId, QUOTE, `B góp ý ${rnd()}`)

    // Dữ liệu cũ hơn staleTime (15 giây) thì khi quay lại tab react-query tải lại thật.
    await page.waitForTimeout(16_000)
    const refetched = page.waitForResponse((r) => r.request().method() === "GET" && r.url().endsWith(projectUrl))
    const other = await ctx.newPage()
    await other.goto("/")
    await page.bringToFront()
    // Chromium headless không luôn phát visibilitychange khi đổi tab, nên phát thêm sự kiện mà react-query lắng nghe.
    await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")))
    const after = (await (await refetched).json()) as { updatedAt: string }
    // Phải thật sự có dữ liệu mới: updatedAt đổi thì trang nhận object project mới.
    expect(after.updatedAt).not.toBe(before.updatedAt)

    await expect(desc).toHaveValue(typed)
  } finally {
    await ctx.close()
  }
})
