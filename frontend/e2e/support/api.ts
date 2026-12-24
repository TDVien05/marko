import { readFileSync } from "node:fs"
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
