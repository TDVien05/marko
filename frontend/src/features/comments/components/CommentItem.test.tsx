import { afterEach, describe, expect, it } from "vitest"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { TooltipProvider } from "@/components/ui/tooltip"
import type { Comment } from "@/lib/types"
import { newDraft, saveDraft } from "../lib/drafts"
import { CommentItem } from "./CommentItem"

// React cần cờ này để act() không cảnh báo trong jsdom.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ME = "me-1"
const DOC = "doc-1"
const comment = (over: Partial<Comment> = {}): Comment => ({
  id: "c1", author: { id: ME, name: "An", avatarUrl: null }, body: "nội dung trên server",
  mentions: [], createdAt: "2026-01-01T00:00:00Z", editedAt: null, deleted: false, ...over,
})

let root: Root | null = null
let host: HTMLDivElement | null = null

function render(c: Comment, opts: { readOnly?: boolean; meId?: string } = {}) {
  host = document.createElement("div")
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => {
    root!.render(
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <CommentItem comment={c} docId={DOC} members={[]} meId={opts.meId ?? ME} isAdmin={false} readOnly={opts.readOnly ?? false} />
        </TooltipProvider>
      </QueryClientProvider>,
    )
  })
  return host
}

function button(el: HTMLElement, label: string) {
  const b = [...el.querySelectorAll("button")].find((x) => x.textContent?.trim() === label)
  if (!b) throw new Error(`không thấy nút ${label}`)
  return b
}

afterEach(() => {
  if (root) act(() => root!.unmount())
  host?.remove()
  root = null
  host = null
  localStorage.clear()
})

describe("CommentItem: sửa dở bằng bản nháp", () => {
  it("có nháp và là comment của mình: ô sửa hiện nội dung nháp, không tự nhận focus", () => {
    saveDraft(ME, DOC, "edit:c1", newDraft({ text: "bản nháp dở" }))
    const el = render(comment())
    const ta = el.querySelector("textarea")
    expect(ta).not.toBeNull()
    expect(ta!.value).toBe("bản nháp dở")
    expect(document.activeElement).not.toBe(ta)
  })

  it("readOnly, đã xoá, hoặc của người khác: không hiện ô sửa dù có nháp", () => {
    saveDraft(ME, DOC, "edit:c1", newDraft({ text: "nháp" }))
    expect(render(comment(), { readOnly: true }).querySelector("textarea")).toBeNull()
    act(() => root!.unmount())
    host!.remove()

    saveDraft(ME, DOC, "edit:c1", newDraft({ text: "nháp" }))
    expect(render(comment({ deleted: true, body: "" })).querySelector("textarea")).toBeNull()
    act(() => root!.unmount())
    host!.remove()

    saveDraft(ME, DOC, "edit:c1", newDraft({ text: "nháp" }))
    expect(render(comment({ author: { id: "other", name: "Bình", avatarUrl: null } })).querySelector("textarea")).toBeNull()
  })

  it("bấm Huỷ: nháp bị xoá khỏi localStorage và hiện lại nội dung từ server", () => {
    saveDraft(ME, DOC, "edit:c1", newDraft({ text: "nháp sẽ bỏ" }))
    const el = render(comment())
    act(() => button(el, "Huỷ").click())
    expect(el.querySelector("textarea")).toBeNull()
    expect(el.textContent).toContain("nội dung trên server")
    expect(localStorage.getItem(`marko:draft:${ME}:${DOC}:edit:c1`)).toBeNull()
  })
})
