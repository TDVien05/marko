import { afterEach, describe, expect, it, vi } from "vitest"
import { useState } from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { TooltipProvider } from "@/components/ui/tooltip"
import type { Member } from "@/lib/types"
import { Composer } from "./Composer"

// React cần cờ này để act() không cảnh báo trong jsdom.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// jsdom thiếu các API mà popover và cmdk dùng.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver
Element.prototype.scrollIntoView ??= () => {}
globalThis.CSS ??= { escape: (s: string) => s } as unknown as typeof CSS

const MEMBERS: Member[] = [
  { id: "u1", name: "Bình Nguyễn", email: "binh@example.com", avatarUrl: null, role: "member", joinedAt: "2026-01-01T00:00:00Z" },
]

let root: Root | null = null
let host: HTMLDivElement | null = null
let setSubmitting: (s: boolean) => void = () => {}
const onChange = vi.fn()

function Harness() {
  const [value, set] = useState("")
  const [submitting, sub] = useState(false)
  setSubmitting = (s) => sub(s)
  return (
    <TooltipProvider>
      <Composer
        label="Nội dung comment"
        value={value}
        mentions={[]}
        onChange={(t, m) => { onChange(t, m); set(t) }}
        members={MEMBERS}
        onSubmit={() => {}}
        submitting={submitting}
      />
    </TooltipProvider>
  )
}

function render() {
  host = document.createElement("div")
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => { root!.render(<Harness />) })
  return host.querySelector("textarea")!
}

// Gõ như người dùng: đặt giá trị qua setter gốc rồi phát sự kiện input để React nhận.
function typeInto(ta: HTMLTextAreaElement, text: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!
  act(() => {
    set.call(ta, text)
    ta.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

afterEach(() => {
  if (root) act(() => root!.unmount())
  host?.remove()
  root = null
  host = null
  onChange.mockClear()
})

describe("Composer khi đang gửi", () => {
  it("submitting: ô chuyển sang readOnly nhưng vẫn giữ focus", () => {
    const ta = render()
    act(() => ta.focus())
    expect(ta.readOnly).toBe(false)
    act(() => setSubmitting(true))
    expect(ta.readOnly).toBe(true)
    expect(ta.disabled).toBe(false)
    expect(document.activeElement).toBe(ta)
  })

  it("submitting: gợi ý đang mở thì đóng lại", () => {
    const ta = render()
    typeInto(ta, "xin chào @Bình")
    expect(ta.getAttribute("aria-expanded")).toBe("true")
    act(() => setSubmitting(true))
    expect(ta.getAttribute("aria-expanded")).toBe("false")
    expect(document.querySelector('[cmdk-item]')).toBeNull()
  })

  it("hết submitting: ô nhận lại chữ và gợi ý mở lại", () => {
    const ta = render()
    typeInto(ta, "nội dung")
    act(() => setSubmitting(true))
    act(() => setSubmitting(false))
    expect(ta.readOnly).toBe(false)
    typeInto(ta, "nội dung gõ tiếp")
    expect(onChange).toHaveBeenLastCalledWith("nội dung gõ tiếp", [])
    typeInto(ta, "xin chào @Bình")
    expect(ta.getAttribute("aria-expanded")).toBe("true")
  })
})
