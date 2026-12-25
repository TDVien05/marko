import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { TooltipProvider } from "@/components/ui/tooltip"
import { AppShell } from "./AppShell"

const refetch = vi.fn()
const projects = vi.hoisted(() => ({ value: {} as object }))
vi.mock("@/features/projects/api", () => ({ useProjects: () => projects.value }))
vi.mock("@/features/auth/api", () => ({ useMe: () => ({ data: { id: "u", name: "An", email: "an@x.test", avatarUrl: null } }), useLogout: () => ({ mutate: vi.fn() }) }))
vi.mock("@/features/notifications/components/NotificationBell", () => ({ NotificationBell: () => null }))

// React cần cờ này để act() không cảnh báo trong jsdom.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLDivElement

function render(path: string) {
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
  act(() => root.render(
    <MemoryRouter initialEntries={[path]}>
      <TooltipProvider><Routes><Route element={<AppShell />}><Route path="*" element={null} /></Route></Routes></TooltipProvider>
    </MemoryRouter>,
  ))
}
const links = () => [...host.querySelectorAll("nav a")].map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("aria-current")])

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
  projects.value = { data: [{ id: "p2", name: "Beta" }, { id: "p1", name: "Alpha" }], isPending: false, isError: false }
})
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals() })

describe("sidebar", () => {
  it("chỉ project đang mở có mục con, mục của trang hiện tại là page", () => {
    render("/p/p1/settings")
    expect(links()).toEqual([
      ["Tất cả project", "/", null],
      ["Alpha", "/p/p1", "true"],
      ["Tài liệu", "/p/p1", null],
      ["Thành viên", "/p/p1/members", null],
      ["Cài đặt", "/p/p1/settings", "page"],
      ["Beta", "/p/p2", null],
    ])
  })

  it("nhớ trạng thái thu gọn", () => {
    render("/")
    const toggle = () => host.querySelector<HTMLButtonElement>("[data-slot=sidebar-trigger]")!
    act(() => toggle().click())
    act(() => root.unmount())
    host.remove()
    render("/")
    expect(toggle().getAttribute("aria-expanded")).toBe("false")
  })

  it("không tải được danh sách thì có nút thử lại", () => {
    projects.value = { data: undefined, isPending: false, isError: true, refetch }
    render("/")
    act(() => host.querySelector<HTMLButtonElement>("nav button")!.click())
    expect(refetch).toHaveBeenCalledTimes(1)
  })
})
