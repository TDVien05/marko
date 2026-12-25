import { afterEach, describe, expect, it, vi } from "vitest"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom"
import type { Project } from "@/lib/types"
import type { ProjectContext } from "../components/ProjectLayout"
import { SettingsPage } from "./SettingsPage"

const mutate = vi.fn()

vi.mock("../api", () => ({
  useUpdateProject: () => ({ mutate, isPending: false, isError: false, error: null }),
  useDeleteProject: () => ({ mutate: vi.fn(), isPending: false, isError: false, error: null, reset: vi.fn() }),
  useSetNotifications: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock("@/features/auth/api", () => ({ useMe: () => ({ data: undefined }) }))
vi.mock("@/features/members/api", () => ({ useRemoveMember: () => ({ mutate: vi.fn(), isPending: false, isError: false, error: null, reset: vi.fn() }) }))

// React cần cờ này để act() không cảnh báo trong jsdom.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const base: Project = {
  id: "p1", name: "Dự án A", description: "Mô tả cũ", role: "admin", emailEnabled: true,
  memberCount: 2, documentCount: 1, updatedAt: "2026-01-01T00:00:00Z",
}

let root: Root | null = null
let host: HTMLDivElement | null = null

// Trang cài đặt đọc project từ Outlet context, nên bọc bằng router giống ProjectLayout.
function Layout({ project }: { project: Project }) {
  return <Outlet context={{ project } satisfies ProjectContext} />
}

function render(project: Project) {
  host ??= document.createElement("div")
  if (!host.isConnected) document.body.appendChild(host)
  root ??= createRoot(host)
  act(() => {
    root!.render(
      <MemoryRouter initialEntries={["/p/p1/settings"]}>
        <Routes>
          <Route path="/p/:projectId" element={<Layout project={project} />}>
            <Route path="settings" element={<SettingsPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )
  })
  return host
}

function field(el: HTMLElement, id: string) {
  return el.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)!
}

// Gõ như người dùng: đặt giá trị qua setter gốc rồi phát sự kiện input để React nhận.
function typeInto(el: HTMLInputElement | HTMLTextAreaElement, text: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const set = Object.getOwnPropertyDescriptor(proto, "value")!.set!
  act(() => {
    set.call(el, text)
    el.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

function submit(el: HTMLElement) {
  act(() => {
    field(el, "s-name").closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
  })
}

afterEach(() => {
  if (root) act(() => root!.unmount())
  host?.remove()
  root = null
  host = null
  mutate.mockReset()
})

describe("GeneralForm trong trang cài đặt: chữ đang gõ không bị ghi đè khi server đổi", () => {
  it("đang gõ mô tả mà updatedAt và description từ server đổi: trang không dựng lại, chữ đang gõ còn", () => {
    const el = render(base)
    typeInto(field(el, "s-desc"), "Mô tả tôi đang gõ dở")
    render({ ...base, updatedAt: "2026-02-01T00:00:00Z", description: "Mô tả mới từ người khác" })
    expect(field(el, "s-desc").value).toBe("Mô tả tôi đang gõ dở")
  })

  it("chưa gõ gì thì ô theo giá trị mới từ server", () => {
    const el = render(base)
    render({ ...base, updatedAt: "2026-02-01T00:00:00Z", name: "Tên mới", description: "Mô tả mới" })
    expect(field(el, "s-name").value).toBe("Tên mới")
    expect(field(el, "s-desc").value).toBe("Mô tả mới")
  })

  it("chữ gõ thêm trong lúc lưu vẫn còn sau khi lưu xong", () => {
    const el = render(base)
    typeInto(field(el, "s-name"), "Dự án B")
    submit(el)
    expect(mutate).toHaveBeenCalledTimes(1)
    expect(mutate.mock.calls[0][0]).toEqual({ name: "Dự án B", description: "Mô tả cũ" })
    // Người dùng gõ tiếp trong lúc đang lưu, rồi server trả về.
    typeInto(field(el, "s-name"), "Dự án B thêm")
    act(() => { mutate.mock.calls[0][1].onSuccess() })
    expect(field(el, "s-name").value).toBe("Dự án B thêm")
  })

  it("không gõ gì thêm sau khi lưu: ô theo giá trị server đã cập nhật", () => {
    const el = render(base)
    typeInto(field(el, "s-name"), "Dự án B")
    submit(el)
    act(() => { mutate.mock.calls[0][1].onSuccess() })
    render({ ...base, name: "Dự án B", updatedAt: "2026-02-01T00:00:00Z" })
    expect(field(el, "s-name").value).toBe("Dự án B")
  })
})
