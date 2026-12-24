import { test } from "@playwright/test"
import { apiFor, deleteProject } from "./support/api"
import { readState } from "./support/env"

// Xoá mọi project lần chạy này đã tạo. Chạy sau tất cả test, kể cả khi có test lỗi.
test("xoá project do lần chạy này tạo", async () => {
  const s = readState()
  const api = await apiFor("a")
  try {
    for (const p of s.projects) await deleteProject(api, p.id, p.name)
  } finally {
    await api.dispose()
  }
})
