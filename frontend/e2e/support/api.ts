import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { waitForLink } from "./mail"
import { expect, request, type APIRequestContext } from "@playwright/test"
import { BASE_URL, ORIGIN, fixture, storagePath, type Who } from "./env"

// Gọi API như một người dùng đã đăng nhập. Mọi request thay đổi dữ liệu phải có Origin (ARCHITECTURE mục 3).
export function apiFor(who: Who): Promise<APIRequestContext> {
  return request.newContext({ baseURL: BASE_URL, storageState: storagePath(who) })
}

const origin = { Origin: ORIGIN }

export async function createProject(ctx: APIRequestContext, name: string): Promise<{ id: string; name: string }> {
  const res = await ctx.post("/api/projects", { headers: origin, data: { name, description: "" } })
  expect(res.status(), await res.text()).toBe(201)
  return (await res.json()) as { id: string; name: string }
}

export async function uploadApi(
  ctx: APIRequestContext,
  endpoint: string,
  name: string,
  fixtureName: string,
): Promise<{ document?: { id: string; title: string }; version?: { id: string; number: number } }> {
  const buffer = readFileSync(fixture(fixtureName))
  const mimeType = name.endsWith(".md") ? "text/markdown" : "text/html"
  const res = await ctx.post(endpoint, { headers: origin, multipart: { file: { name, mimeType, buffer } } })
  expect(res.status(), await res.text()).toBe(201)
  return (await res.json()) as { document?: { id: string; title: string }; version?: { id: string; number: number } }
}

export async function documentDetail(
  ctx: APIRequestContext,
  docId: string,
): Promise<{ id: string; title: string; latestVersion: number; versions: { id: string; number: number }[] }> {
  const res = await ctx.get(`/api/documents/${docId}`)
  expect(res.status()).toBe(200)
  return (await res.json()) as never
}

export async function threadsOf(ctx: APIRequestContext, docId: string) {
  const res = await ctx.get(`/api/documents/${docId}/threads`)
  expect(res.status()).toBe(200)
  return (await res.json()) as {
    latestVersion: number
    threads: {
      id: string
      anchor: { exact: string } | null
      resolvedAt: string | null
      comments: { body: string; mentions: { id: string }[] }[]
    }[]
  }
}

export async function deleteProject(ctx: APIRequestContext, projectId: string, name: string) {
  const res = await ctx.delete(`/api/projects/${projectId}`, { headers: origin, data: { confirmName: name } })
  expect(res.status(), await res.text()).toBe(204)
}

export async function docVersionId(ctx: APIRequestContext, docId: string): Promise<string> {
  return (await documentDetail(ctx, docId)).versions[0].id
}

// Thread trên đoạn QUOTE-like; start/end đo bằng đơn vị UTF-16 như server (end - start = độ dài exact).
export async function createThreadApi(
  ctx: APIRequestContext,
  docId: string,
  versionId: string,
  exact: string,
  body: string,
): Promise<{ threadId: string; commentId: string }> {
  const threadId = randomUUID()
  const commentId = randomUUID()
  const res = await ctx.post(`/api/documents/${docId}/threads`, {
    headers: origin,
    data: {
      id: threadId, commentId, versionId,
      anchor: { exact, prefix: "", suffix: "", start: 0, end: exact.length },
      body, mentionIds: [],
    },
  })
  expect(res.status(), await res.text()).toBe(201)
  return { threadId, commentId }
}

export async function replyApi(ctx: APIRequestContext, threadId: string, body: string) {
  const res = await ctx.post(`/api/threads/${threadId}/comments`, { headers: origin, data: { id: randomUUID(), body, mentionIds: [] } })
  expect(res.status(), await res.text()).toBe(201)
}

export async function editCommentApi(ctx: APIRequestContext, commentId: string, body: string, mentionIds: string[]) {
  const res = await ctx.patch(`/api/comments/${commentId}`, { headers: origin, data: { body, mentionIds } })
  expect(res.status(), await res.text()).toBe(200)
}

export async function inviteApi(ctx: APIRequestContext, projectId: string, email: string) {
  const res = await ctx.post(`/api/projects/${projectId}/invitations`, { headers: origin, data: { emails: [email], role: "member" } })
  expect(res.status(), await res.text()).toBe(200)
}

// Mời một người dùng vào project rồi họ nhận lời mời. Tìm mail theo tên project vì các spec dùng chung hộp thư.
export async function addMember(projectId: string, who: Who, email: string, admin: Who = "a") {
  const a = await apiFor(admin)
  await inviteApi(a, projectId, email)
  const { name } = (await (await a.get(`/api/projects/${projectId}`)).json()) as { name: string }
  const token = await waitForLink(email, name, /\/invite\/([A-Za-z0-9_-]+)/)
  const res = await (await apiFor(who)).post("/api/invitations/accept", { headers: origin, data: { token } })
  expect(res.status(), await res.text()).toBe(200)
}
