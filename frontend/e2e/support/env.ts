import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

// Cấu hình chung cho e2e. Chạy trên stack thật: docker compose (API, Mailpit) và vite hoặc E2E_BASE_URL.
export const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:5173"
export const ORIGIN = new URL(BASE_URL).origin
export const MAILPIT_URL = process.env.E2E_MAILPIT_URL ?? "http://localhost:8025"
export const IS_PROD_BUILD = !!process.env.E2E_BASE_URL

export const FRONTEND_DIR = fileURLToPath(new URL("../..", import.meta.url))
export const OUT_DIR = join(FRONTEND_DIR, "test-results")
export const SCREENS_DIR = join(OUT_DIR, "screens")
export const FIXTURES_DIR = join(FRONTEND_DIR, "e2e", "fixtures")
const STATE_FILE = join(OUT_DIR, "e2e-state.json")

export type Who = "a" | "b" | "c" | "d"
export type State = {
  runId: string
  users: Record<Who, { email: string; name: string }>
  // Project tạo trong lần chạy này, teardown xoá theo danh sách này.
  projects: { id: string; name: string }[]
}

const NAMES: Record<Who, string> = { a: "An Thử Nghiệm", b: "Bình Thử Nghiệm", c: "Cường Thử Nghiệm", d: "Dũng Thử Nghiệm" }

export function createState(): State {
  const runId = Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  const mail = (who: Who) => `e2e-${who}-${runId}@marko-e2e.test`
  const state: State = {
    runId,
    users: {
      a: { email: mail("a"), name: NAMES.a },
      b: { email: mail("b"), name: NAMES.b },
      c: { email: mail("c"), name: NAMES.c },
      d: { email: mail("d"), name: NAMES.d },
    },
    projects: [],
  }
  writeState(state)
  return state
}

export function readState(): State {
  if (!existsSync(STATE_FILE)) throw new Error("Chưa có e2e-state.json: setup chưa chạy")
  return JSON.parse(readFileSync(STATE_FILE, "utf8")) as State
}

export function writeState(s: State) {
  mkdirSync(OUT_DIR, { recursive: true })
  writeFileSync(STATE_FILE, JSON.stringify(s, null, 2))
}

export function recordProject(id: string, name: string) {
  const s = readState()
  s.projects.push({ id, name })
  writeState(s)
}

export const storagePath = (who: Who) => join(OUT_DIR, "auth", `${who}.json`)
export const fixture = (name: string) => join(FIXTURES_DIR, name)
export const url = (path: string) => new URL(path, BASE_URL).href
