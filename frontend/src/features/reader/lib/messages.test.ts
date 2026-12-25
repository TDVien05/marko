import { describe, expect, it } from "vitest"
import { parseViewerMessage } from "./messages"

const anchor = { exact: "abc", prefix: "p", suffix: "s", start: 3, end: 6 }
const rect = { top: 1, left: 2, width: 3, height: 4 }

describe("parseViewerMessage", () => {
  it("nhận message hợp lệ", () => {
    expect(parseViewerMessage({ type: "marko:selection", selection: { anchor, rect } })).not.toBeNull()
    expect(parseViewerMessage({ type: "marko:thread-click", id: "x" })).toEqual({ type: "marko:thread-click", id: "x" })
  })
  it("từ chối dữ liệu giả mạo", () => {
    expect(parseViewerMessage(null)).toBeNull()
    expect(parseViewerMessage({ type: "marko:unknown" })).toBeNull()
    expect(parseViewerMessage({ type: "marko:selection", selection: { anchor: { ...anchor, end: 99 }, rect } })).toBeNull()
    expect(parseViewerMessage({ type: "marko:selection", selection: { anchor: { ...anchor, exact: "   ", end: 6 }, rect } })).toBeNull()
    expect(parseViewerMessage({ type: "marko:thread-click", id: "x".repeat(500) })).toBeNull()
    expect(parseViewerMessage({ type: "marko:selection", selection: { anchor, rect: { ...rect, top: Infinity } } })).toBeNull()
  })
  it("cắt danh sách quá dài", () => {
    const headings = Array.from({ length: 5000 }, (_, i) => ({ id: `h${i}`, level: 2, text: "t".repeat(1000) }))
    const m = parseViewerMessage({ type: "marko:ready", headings })
    expect(m?.type === "marko:ready" && m.headings.length).toBe(500)
    expect(m?.type === "marko:ready" && m.headings[0].text.length).toBe(200)
  })
})

describe("parseViewerMessage: đầu vào thù địch", () => {
  const good = { exact: "abc", prefix: "p", suffix: "s", start: 3, end: 6 }
  const rect = { top: 1, left: 2, width: 3, height: 4 }

  it("kiểu sai không ném lỗi, bị từ chối", () => {
    const wrong: unknown[] = [
      undefined, 0, "marko:ready", [], [{ type: "marko:ready" }], { type: 42 }, { type: ["marko:ready"] },
      { type: "marko:ready", headings: "x" }, { type: "marko:ready", headings: { length: 3 } },
      { type: "marko:selection" }, { type: "marko:selection", selection: "x" }, { type: "marko:selection", selection: [] },
      { type: "marko:anchors-resolved", results: null }, { type: "marko:thread-click", id: 7 },
      { type: "marko:thread-click", id: "" }, { type: "marko:active-heading", id: 3 }, { type: "marko:active-heading" },
      { type: "marko:thread-hidden", id: {} },
    ]
    for (const v of wrong) expect(() => parseViewerMessage(v)).not.toThrow()
    for (const v of wrong) expect(parseViewerMessage(v)).toBeNull()
  })

  it("NaN, Infinity, số âm và số thập phân trong anchor và rect bị từ chối", () => {
    const bad = [
      { ...good, start: NaN, end: NaN },
      { ...good, start: 3.5, end: 6.5 },
      { ...good, start: -3, end: 0 },
      { ...good, end: Infinity },
      { ...good, start: 1e300, end: 1e300 + 3 },
    ]
    for (const anchor of bad) expect(parseViewerMessage({ type: "marko:selection", selection: { anchor, rect } })).toBeNull()
    for (const r of [{ ...rect, top: NaN }, { ...rect, width: -1 }, { ...rect, height: -0.5 }, { ...rect, left: -Infinity }, { ...rect, top: "1" }]) {
      expect(parseViewerMessage({ type: "marko:selection", selection: { anchor: good, rect: r } })).toBeNull()
    }
    const resolved = parseViewerMessage({ type: "marko:anchors-resolved", results: [{ id: "a", start: NaN }, { id: "b", start: 1.5 }, { id: "c", start: undefined }, { id: "d", start: 4 }] })
    expect(resolved).toEqual({ type: "marko:anchors-resolved", results: [{ id: "d", start: 4 }] })
  })

  it("chuỗi quá dài bị từ chối, không cắt lặng lẽ thành giá trị khác", () => {
    const huge = "a".repeat(5_000_000)
    expect(parseViewerMessage({ type: "marko:selection", selection: { anchor: { ...good, exact: huge, end: 3 + huge.length }, rect } })).toBeNull()
    expect(parseViewerMessage({ type: "marko:selection", selection: { anchor: { ...good, prefix: huge }, rect } })).toBeNull()
    expect(parseViewerMessage({ type: "marko:selection", selection: { anchor: { ...good, suffix: "s".repeat(65) }, rect } })).toBeNull()
    expect(parseViewerMessage({ type: "marko:thread-click", id: huge })).toBeNull()
    expect(parseViewerMessage({ type: "marko:thread-hidden", id: "x".repeat(101) })).toBeNull()
    expect(parseViewerMessage({ type: "marko:active-heading", id: huge })).toBeNull()
  })

  it("mảng khổng lồ được cắt, không duyệt hết", () => {
    const headings = Array.from({ length: 200_000 }, (_, i) => ({ id: `h${i}`, level: 1, text: "t" }))
    const m = parseViewerMessage({ type: "marko:ready", headings })
    expect(m?.type === "marko:ready" && m.headings.length).toBe(500)
    const results = Array.from({ length: 200_000 }, (_, i) => ({ id: `r${i}`, start: i }))
    const r = parseViewerMessage({ type: "marko:anchors-resolved", results })
    expect(r?.type === "marko:anchors-resolved" && r.results.length).toBe(501)
  })

  it("mảng có phần tử hỏng: bỏ phần tử hỏng, giữ phần tử đúng", () => {
    const m = parseViewerMessage({
      type: "marko:ready",
      headings: [null, 1, "h", { id: "ok", level: 2, text: "Đúng" }, { id: "x", level: 4, text: "level sai" }, { id: "", level: 1, text: "rỗng" }, { id: "y", level: 1, text: 9 }],
    })
    expect(m).toEqual({ type: "marko:ready", headings: [{ id: "ok", level: 2, text: "Đúng" }] })
  })

  it("khoá prototype và thuộc tính lạ không đổi kết quả, không làm bẩn Object.prototype", () => {
    const payload = JSON.parse('{"type":"marko:thread-click","id":"x","__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted2":1}}}')
    expect(parseViewerMessage(payload)).toEqual({ type: "marko:thread-click", id: "x" })
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(({} as Record<string, unknown>).polluted2).toBeUndefined()
    const sel = JSON.parse('{"type":"marko:selection","selection":{"anchor":{"exact":"abc","prefix":"","suffix":"","start":0,"end":3,"__proto__":{"x":1}},"rect":{"top":0,"left":0,"width":1,"height":1}}}')
    expect(parseViewerMessage(sel)).not.toBeNull()
    expect(parseViewerMessage({ type: "__proto__" })).toBeNull()
    expect(parseViewerMessage({ type: "constructor" })).toBeNull()
    expect(parseViewerMessage({ type: "toString" })).toBeNull()
  })

  it("NUL trong anchor bị từ chối, NUL trong id không làm hàm ném lỗi", () => {
    expect(parseViewerMessage({ type: "marko:selection", selection: { anchor: { ...good, exact: "a\u0000c" }, rect } })).toBeNull()
    expect(parseViewerMessage({ type: "marko:selection", selection: { anchor: { ...good, prefix: "\u0000" }, rect } })).toBeNull()
    expect(parseViewerMessage({ type: "marko:selection", selection: { anchor: { ...good, suffix: "a\u0000" }, rect } })).toBeNull()
    expect(() => parseViewerMessage({ type: "marko:thread-click", id: "ab\u0000cd" })).not.toThrow()
  })

  it("BigInt, object lồng vòng và tham chiếu tự thân không ném lỗi", () => {
    const cyc: Record<string, unknown> = { type: "marko:ready" }
    cyc.headings = [cyc]
    expect(() => parseViewerMessage(cyc)).not.toThrow()
    expect(parseViewerMessage({ type: "marko:thread-click", id: 1n })).toBeNull()
    expect(parseViewerMessage({ type: "marko:selection", selection: { anchor: { ...good, start: 1n, end: 4n }, rect } })).toBeNull()
    expect(parseViewerMessage({ type: "marko:comment-shortcut", extra: { deep: { deeper: [1, 2, 3] } } })).toEqual({ type: "marko:comment-shortcut" })
  })
})

describe("parseViewerMessage: message sửa", () => {
  it("nhận message hợp lệ", () => {
    expect(parseViewerMessage({ type: "marko:edit", id: "0:5", html: "a<b>b</b>" })).toEqual({ type: "marko:edit", id: "0:5", html: "a<b>b</b>" })
    const state = { bold: true, italic: null, link: "https://x.vn" }
    expect(parseViewerMessage({ type: "marko:edit-state", state, undo: true, redo: false })).toEqual({ type: "marko:edit-state", state, undo: true, redo: false })
    expect(parseViewerMessage({ type: "marko:edit-state", state: null, undo: false, redo: false })).not.toBeNull()
    expect(parseViewerMessage({ type: "marko:edit-shortcut", key: "save" })).toEqual({ type: "marko:edit-shortcut", key: "save" })
  })
  it("từ chối html quá dài và sai kiểu", () => {
    expect(parseViewerMessage({ type: "marko:edit", id: "a", html: "x".repeat(4 * 1024 * 1024 + 1) })).toBeNull()
    expect(parseViewerMessage({ type: "marko:edit", id: "", html: "x" })).toBeNull()
    expect(parseViewerMessage({ type: "marko:edit", id: "a", html: 5 })).toBeNull()
    expect(parseViewerMessage({ type: "marko:edit-state", state: { bold: "yes", italic: null, link: null }, undo: true, redo: true })).toBeNull()
    expect(parseViewerMessage({ type: "marko:edit-state", state: { bold: true, italic: null, link: "x".repeat(2049) }, undo: true, redo: true })).toBeNull()
    expect(parseViewerMessage({ type: "marko:edit-state", state: null, undo: 1, redo: true })).toBeNull()
    expect(parseViewerMessage({ type: "marko:edit-shortcut", key: "delete" })).toBeNull()
  })
})
