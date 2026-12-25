// Message từ iframe là dữ liệu không tin cậy: script trong file HTML có thể tự giả mạo.
// Kiểm tra schema và độ dài bằng tay, cắt danh sách quá dài, bỏ phần tử sai.
import { LIMITS, type Anchor, type HeadingInfo, type Rect, type ResolvedResult, type ViewerMessage } from "@/viewer/protocol"

const MAX_OFFSET = 50_000_000

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= LIMITS.idLength
const isOffset = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_OFFSET
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e7

/** Cùng luật với server: exact 1–2000 đơn vị UTF-16, không chỉ có khoảng trắng, prefix/suffix tối đa 64, không NUL. */
export function parseAnchor(v: unknown): Anchor | null {
  if (!isObj(v)) return null
  const { exact, prefix, suffix, start, end } = v
  if (typeof exact !== "string" || typeof prefix !== "string" || typeof suffix !== "string") return null
  if (exact.length < 1 || exact.length > LIMITS.anchorExact || /^\s*$/.test(exact)) return null
  if (prefix.length > LIMITS.anchorContext || suffix.length > LIMITS.anchorContext) return null
  if (!isOffset(start) || !isOffset(end) || end - start !== exact.length) return null
  if (exact.includes("\u0000") || prefix.includes("\u0000") || suffix.includes("\u0000")) return null
  return { exact, prefix, suffix, start, end }
}

function parseRect(v: unknown): Rect | null {
  if (!isObj(v) || !isNum(v.top) || !isNum(v.left) || !isNum(v.width) || !isNum(v.height)) return null
  if (v.width < 0 || v.height < 0) return null
  return { top: v.top, left: v.left, width: v.width, height: v.height }
}

export function parseViewerMessage(data: unknown): ViewerMessage | null {
  if (!isObj(data) || typeof data.type !== "string") return null
  switch (data.type) {
    case "marko:ready": {
      if (!Array.isArray(data.headings)) return null
      const headings: HeadingInfo[] = []
      for (const h of data.headings.slice(0, LIMITS.maxHeadings)) {
        if (!isObj(h) || !isId(h.id) || typeof h.text !== "string") continue
        if (h.level !== 1 && h.level !== 2 && h.level !== 3) continue
        headings.push({ id: h.id, level: h.level, text: h.text.slice(0, LIMITS.headingText) })
      }
      return { type: "marko:ready", headings }
    }
    case "marko:selection": {
      if (data.selection === null) return { type: "marko:selection", selection: null }
      if (!isObj(data.selection)) return null
      const anchor = parseAnchor(data.selection.anchor)
      const rect = parseRect(data.selection.rect)
      return anchor && rect ? { type: "marko:selection", selection: { anchor, rect } } : null
    }
    case "marko:anchors-resolved": {
      if (!Array.isArray(data.results)) return null
      const results: ResolvedResult[] = []
      for (const r of data.results.slice(0, LIMITS.maxAnchors)) {
        if (!isObj(r) || !isId(r.id)) continue
        if (r.start !== null && !isOffset(r.start)) continue
        results.push({ id: r.id, start: r.start })
      }
      return { type: "marko:anchors-resolved", results }
    }
    case "marko:thread-click":
    case "marko:thread-hidden":
      return isId(data.id) ? { type: data.type, id: data.id } : null
    case "marko:active-heading":
      return data.id === null || isId(data.id) ? { type: "marko:active-heading", id: data.id } : null
    case "marko:comment-shortcut":
      return { type: "marko:comment-shortcut" }
    case "marko:edit":
      return isId(data.id) && typeof data.html === "string" && data.html.length <= LIMITS.editHtml ? { type: "marko:edit", id: data.id, html: data.html } : null
    case "marko:edit-state": {
      const s = data.state
      if (typeof data.undo !== "boolean" || typeof data.redo !== "boolean") return null
      if (s === null) return { type: "marko:edit-state", state: null, undo: data.undo, redo: data.redo }
      if (!isObj(s) || (s.bold !== null && typeof s.bold !== "boolean") || (s.italic !== null && typeof s.italic !== "boolean")) return null
      if (s.link !== null && (typeof s.link !== "string" || s.link.length > LIMITS.href)) return null
      return { type: "marko:edit-state", state: { bold: s.bold, italic: s.italic, link: s.link }, undo: data.undo, redo: data.redo }
    }
    case "marko:edit-shortcut":
      return data.key === "link" || data.key === "save" ? { type: "marko:edit-shortcut", key: data.key } : null
    default:
      return null
  }
}
