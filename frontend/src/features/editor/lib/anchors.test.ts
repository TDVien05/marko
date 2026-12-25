import { describe, expect, it } from "vitest"
import { createAnchor } from "@/viewer/anchor"
import type { Anchor } from "@/viewer/protocol"
import { place, rebase, squash } from "./anchors"

/** Anchor của đoạn `part` trong `text`, như viewer tạo khi bôi đen. */
function pick(text: string, part: string, from = 0): Anchor {
  const i = text.indexOf(part, from)
  expect(i).toBeGreaterThanOrEqual(0)
  return createAnchor(text, i, i + part.length)!
}

// Chữ render của version đã lưu: giữa các khối có xuống dòng.
const SAVED = "Kế hoạch phát hành\nTrang đọc phải hiện nội dung trong 2 giây.\nNgười dùng 😀 mở tài liệu ở mạng 4G.\nLưu ý\nXin chào cả nhà.\nLưu ý\nTạm biệt cả nhà."

describe("squash", () => {
  it("bỏ mọi khoảng trắng và nhớ vị trí gốc", () => {
    const s = squash("a b\n\u00a0c\t")
    expect(s.text).toBe("abc")
    expect(s.at).toEqual([0, 2, 5])
  })
  it("giữ nguyên tiếng Việt và emoji", () => {
    const s = squash("Việt 😀 Nam")
    expect(s.text).toBe("Việt😀Nam")
    expect(s.at.length).toBe(s.text.length)
  })
})

describe("place", () => {
  it("tìm đoạn khi khoảng trắng lệch", () => {
    const text = "Một   đoạn\n\nvăn dài\nở đây"
    const span = place(text, pick("Một đoạn văn dài ở đây", "đoạn văn dài"))
    expect(span && text.slice(span.start, span.end)).toBe("đoạn\n\nvăn dài")
  })
  it("tìm đoạn qua hai khối khi khối trong trình sửa dính liền nhau", () => {
    const anchor = pick(SAVED, "mở tài liệu ở mạng 4G.\nLưu ý\nXin chào")
    const editor = "Kế hoạch phát hànhTrang đọc phải hiện nội dung trong 2 giây.Người dùng 😀 mở tài liệu ở mạng 4G.Lưu ýXin chào cả nhà.Lưu ýTạm biệt cả nhà."
    const span = place(editor, anchor)
    expect(span && editor.slice(span.start, span.end)).toBe("mở tài liệu ở mạng 4G.Lưu ýXin chào")
  })
  it("không tìm thấy thì null", () => {
    expect(place("hoàn toàn khác", pick(SAVED, "Trang đọc phải hiện nội dung"))).toBeNull()
  })
})

describe("rebase", () => {
  it("chữ không đổi: ra đúng đoạn trong bản đã lưu", () => {
    const a = rebase(pick(SAVED, "nội dung trong 2 giây"), SAVED)!
    expect(a.exact).toBe("nội dung trong 2 giây")
    expect(SAVED.slice(a.start, a.end)).toBe(a.exact)
  })

  it("có chữ mới gõ phía trước: anchor vẫn trỏ đúng đoạn cũ, vị trí tính theo bản đã lưu", () => {
    const typed = "Đoạn mới gõ chưa lưu.\n" + SAVED
    const a = rebase(pick(typed, "Người dùng 😀 mở tài liệu"), SAVED)!
    expect(a.exact).toBe("Người dùng 😀 mở tài liệu")
    expect(a.start).toBe(SAVED.indexOf("Người dùng"))
    expect(SAVED.slice(a.start, a.end)).toBe(a.exact)
  })

  it("trình sửa không có khoảng trắng giữa khối: ra đoạn có xuống dòng của bản đã lưu", () => {
    const editor = SAVED.replace(/\n/g, "")
    const a = rebase(pick(editor, "ở mạng 4G.Lưu ýXin chào"), SAVED)!
    expect(a.exact).toBe("ở mạng 4G.\nLưu ý\nXin chào")
  })

  it("đoạn lặp: chọn đúng chỗ nhờ ngữ cảnh", () => {
    const second = rebase(pick(SAVED, "Lưu ý", SAVED.indexOf("Lưu ý") + 1), SAVED)!
    expect(second.start).toBe(SAVED.lastIndexOf("Lưu ý"))
    const first = rebase(pick(SAVED, "Lưu ý"), SAVED)!
    expect(first.start).toBe(SAVED.indexOf("Lưu ý"))
  })

  it("emoji không bị cắt đôi", () => {
    const a = rebase(pick(SAVED, "😀 mở tài liệu"), SAVED)!
    expect(a.exact).toBe("😀 mở tài liệu")
  })

  it("chữ vừa gõ, chưa có trong bản đã lưu: null", () => {
    const typed = SAVED.replace("Xin chào cả nhà.", "Xin chào cả nhà. Câu mới thêm vào.")
    expect(rebase(pick(typed, "Câu mới thêm vào."), SAVED)).toBeNull()
  })

  it("đoạn gần giống nhưng đã sửa một chữ: null, không gắn nhầm câu", () => {
    const typed = SAVED.replace("trong 2 giây", "trong 3 giây")
    expect(rebase(pick(typed, "hiện nội dung trong 3 giây."), SAVED)).toBeNull()
  })
})
