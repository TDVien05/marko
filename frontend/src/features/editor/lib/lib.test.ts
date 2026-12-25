import { afterEach, describe, expect, it, vi } from "vitest"
import { clearEditDraft, loadEditDraft, saveEditDraft } from "./draft"
import { lockedInline } from "./extensions"
import { cleanPastedHtml } from "./paste"
import { completeUrl, isSafeUrl } from "./url"

describe("bản nháp", () => {
  afterEach(() => { vi.restoreAllMocks(); localStorage.clear() })
  const d = { content: "# Tiếng Việt\n", baseVersionId: "v1" }

  it("lưu theo từng người và từng tài liệu", () => {
    expect(saveEditDraft("u", "d", d)).toBe(true)
    expect(localStorage.getItem("marko:edit:u:d")).not.toBeNull()
    expect(loadEditDraft("u", "d")).toEqual(d)
    expect(loadEditDraft("u2", "d")).toBeNull()
    clearEditDraft("u", "d")
    expect(loadEditDraft("u", "d")).toBeNull()
  })
  it("nháp hỏng thì coi như không có", () => {
    for (const s of ["{", "1", '{"content":1,"baseVersionId":"v"}']) {
      localStorage.setItem("marko:edit:u:d", s)
      expect(loadEditDraft("u", "d")).toBeNull()
    }
  })
  it("hết dung lượng thì báo false", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("", "QuotaExceededError") })
    expect(saveEditDraft("u", "d", d)).toBe(false)
  })
})

describe("địa chỉ", () => {
  it("chỉ nhận http, https, mailto, # và đường dẫn tương đối", () => {
    for (const u of ["https://a.vn", "HTTP://a", "mailto:a@b.vn", "#x", "../a.md", "a b.md", "?x=1:2"]) expect(isSafeUrl(u), u).toBe(true)
    for (const u of ["", null, "javascript:alert(1)", " java\nscript:x", "\u0001javascript:x", "data:text/html,1", "vbscript:x", "file:///c"]) expect(isSafeUrl(u), String(u)).toBe(false)
  })
  it("tự thêm https:// cho tên miền", () => {
    expect(completeUrl(" vnexpress.net/a ")).toBe("https://vnexpress.net/a")
    expect(completeUrl("a@b.vn")).toBe("mailto:a@b.vn")
    expect(completeUrl("huong-dan.md")).toBe("huong-dan.md")
  })
})

it("lấy trọn phần tử HTML trong câu", () => {
  expect(lockedInline("<kbd>Ctrl</kbd> x")).toBe("<kbd>Ctrl</kbd>")
  expect(lockedInline("<b>a<b>c</b></b>d")).toBe("<b>a<b>c</b></b>")
  expect(lockedInline('<img src="a>b"> x')).toBe('<img src="a>b">')
  expect(lockedInline("[^1] x")).toBe("[^1]")
  expect(lockedInline("<!-- a --> x")).toBe("<!-- a -->")
  expect(lockedInline("<https://a.vn>")).toBeNull()
  expect(lockedInline("< 5")).toBeNull()
})

describe("dán", () => {
  it("danh sách của Word thành danh sách thật, giữ cấp", () => {
    const li = (level: number, mark: string, s: string) => `<p class=MsoListParagraph style='mso-list:l0 level${level} lfo1'><![if !supportLists]><span style='mso-list:Ignore'>${mark}<span>&nbsp;</span></span><![endif]>${s}</p>`
    const out = cleanPastedHtml(`<style>x</style>${li(1, "·", "a")}${li(2, "o", "b")}${li(1, "·", "c")}<p>giữa</p>${li(1, "1.", "d")}`)
    const body = new DOMParser().parseFromString(out, "text/html").body
    expect(body.querySelectorAll(":scope > ul > li")).toHaveLength(2)
    expect(body.querySelector("ul ul > li")?.textContent).toBe("b")
    expect(body.querySelector("ol > li")?.textContent).toBe("d")
    expect(body.textContent).not.toMatch(/[·x]/)
  })
  it("bỏ lớp bọc đậm giả của Google Docs", () => {
    expect(cleanPastedHtml('<b style="font-weight:normal;"><p>a <b>đậm</b></p></b>')).toBe("<p>a <b>đậm</b></p>")
  })
})
