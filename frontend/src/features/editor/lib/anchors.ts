// Đưa anchor qua lại giữa chữ của trình sửa và chữ render của version đã lưu. Hai bên khác nhau ở khoảng trắng giữa các khối,
// nên mọi so khớp chạy trên bản đã bỏ khoảng trắng. Hàm thuần, không đụng DOM.
import { createAnchor, resolveAnchor } from "@/viewer/anchor"
import type { Anchor } from "@/viewer/protocol"

export type Span = { start: number; end: number }

const strip = (s: string) => s.replace(/\s+/g, "")

/** Bỏ mọi khoảng trắng. `at[i]` là vị trí trong chuỗi gốc của ký tự thứ i còn lại. */
export function squash(text: string): { text: string; at: number[] } {
  let out = ""
  const at: number[] = []
  for (let i = 0; i < text.length; i++) {
    if (/\s/.test(text[i])) continue
    out += text[i]
    at.push(i)
  }
  return { text: out, at }
}

/** Tìm anchor trong `text` (cả khi lệch khoảng trắng) và trả vị trí trong `text`. `sq` truyền vào để tìm nhiều anchor trên một văn bản. */
export function place(text: string, anchor: Anchor, sq = squash(text)): Span | null {
  const exact = strip(anchor.exact)
  if (!exact) return null
  const found = resolveAnchor(sq.text, { exact, prefix: strip(anchor.prefix), suffix: strip(anchor.suffix), start: anchor.start, end: anchor.start + exact.length })
  if (!found || found.end <= found.start) return null
  return { start: sq.at[found.start], end: sq.at[found.end - 1] + 1 }
}

/**
 * Anchor của chữ đang sửa → anchor trên chữ của version đã lưu, để gửi lên server.
 * Chỉ nhận đoạn giống hệt (sau khi bỏ khoảng trắng): tìm gần đúng ở đây sẽ gắn comment nhầm câu.
 */
export function rebase(anchor: Anchor, baseText: string): Anchor | null {
  const found = place(baseText, anchor)
  if (!found || strip(baseText.slice(found.start, found.end)) !== strip(anchor.exact)) return null
  return createAnchor(baseText, found.start, found.end)
}
