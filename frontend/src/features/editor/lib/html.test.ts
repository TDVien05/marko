import { describe, expect, it } from "vitest"
import { applyEdits, cleanRegion, normalizeSource } from "./html"

describe("cleanRegion", () => {
  it("không đổi thì trả null, kể cả khi file viết khác chuẩn", () => {
    for (const src of ["a&nbsp;b &amp; c", "<STRONG>đậm</STRONG> x", `<a href='/x?a=1&b=2'>l</a>`, "a<br/>b", "dòng<!--c-->"]) {
      const html = new DOMParser().parseFromString(src, "text/html").body.innerHTML
      expect(cleanRegion(html, src), src).toBeNull()
    }
  })
  it("bỏ nbsp trình duyệt tự chèn, giữ nbsp có sẵn", () => {
    expect(cleanRegion("a&nbsp;b", "ab")).toBe("a b")
    expect(cleanRegion("a&nbsp;b c", "a&nbsp;b")).toBe("a&nbsp;b c")
  })
  it("br cuối do trình duyệt thêm bị bỏ, br có sẵn thì giữ", () => {
    expect(cleanRegion("abc<br>", "abc")).toBeNull()
    expect(cleanRegion("abcd<br>", "abc")).toBe("abcd")
    expect(cleanRegion("abc<br>", "abc<br>")).toBeNull()
  })
  it("xoá hết chữ thì thành rỗng", () => {
    expect(cleanRegion("<br>", "abc")).toBe("")
  })
  it("lọc thẻ và thuộc tính", () => {
    expect(cleanRegion("<div>a</div><div>b</div>", "a<br>b")).toBeNull()
    expect(cleanRegion('a <span style="color:red">b</span>', "a b")).toBeNull()
    expect(cleanRegion("<strike>x</strike> y", "a")).toBe("<s>x</s> y")
    expect(cleanRegion('a<img src=x onerror="alert(1)">b', "a")).toBe("ab")
    expect(cleanRegion("a<script>alert(1)</script>b<style>p{}</style>", "a")).toBe("ab")
    expect(cleanRegion('<b onclick="x()">đậm</b><b></b> &lt;tag&gt;', "a")).toBe("<b>đậm</b> &lt;tag&gt;")
  })
  it("link: href mới phải an toàn, href sẵn có được giữ", () => {
    expect(cleanRegion('<a href="javascript:alert(1)">x</a>', "a")).toBe("x")
    expect(cleanRegion('<a href="https://v.vn/?a=1&amp;b=2">x</a>', "a")).toBe('<a href="https://v.vn/?a=1&amp;b=2">x</a>')
    expect(cleanRegion('<a href="tel:+84123">gọi</a> thêm', '<a href="tel:+84123">gọi</a>')).toBe('<a href="tel:+84123">gọi</a> thêm')
    expect(cleanRegion('<a href="tel:+84123">gọi</a>', '<a href="tel:+84123">gọi</a>')).toBeNull()
  })
})

describe("applyEdits", () => {
  const text = "<p>Xin chào 🚀</p>\n<style>p{}</style>\n<p>Tiếng Việt &amp; <STRONG>thêm</STRONG></p>"
  const span = (s: string) => `${text.indexOf(s)}:${text.indexOf(s) + s.length}`
  it("chỉ đổi đúng đoạn, sau emoji và tiếng Việt", () => {
    const a = "Xin chào 🚀"
    const b = "Tiếng Việt &amp; <STRONG>thêm</STRONG>"
    const out = applyEdits(text, new Map([[span(a), "Xin chào 🚀!"], [span(b), "Tiếng Việt &amp; <strong>thêm</strong> nữa"]]))
    expect(out).toBe("<p>Xin chào 🚀!</p>\n<style>p{}</style>\n<p>Tiếng Việt &amp; <strong>thêm</strong> nữa</p>")
  })
  it("đoạn không đổi giữ nguyên từng ký tự và không phụ thuộc thứ tự", () => {
    const b = "Tiếng Việt &amp; <STRONG>thêm</STRONG>"
    expect(applyEdits(text, new Map([[span(b), "Tiếng Việt &amp; <strong>thêm</strong>"]]))).toBe(text)
    expect(applyEdits(text, new Map())).toBe(text)
  })
  it("bỏ id sai hoặc chồng nhau", () => {
    expect(applyEdits(text, new Map([["9999:99999", "x"], ["a:b", "x"], ["5:2", "x"]]))).toBe(text)
  })
  it("đoạn vốn bắt đầu bằng dòng trống không bị thêm dòng", () => {
    expect(applyEdits("<p>\n  a\n</p>", new Map([["3:8", "\n  ab\n"]]))).toBe("<p>\n  ab\n</p>")
  })
  it("dòng đầu của pre được giữ", () => {
    const pre = "<pre>a\nb</pre>"
    expect(applyEdits(pre, new Map([["5:8", "\na\nb"]]))).toBe("<pre>\n\na\nb</pre>")
    const pre2 = "<pre>\n\na</pre>"
    expect(applyEdits(pre2, new Map([["6:8", "\nax"]]))).toBe("<pre>\n\nax</pre>")
  })
})

describe("normalizeSource", () => {
  it("bỏ BOM, đổi CRLF, chuẩn NFC", () => {
    expect(normalizeSource("\ufeffa\r\nb\rc")).toBe("a\nb\nc")
    expect(normalizeSource("Vie\u0302\u0323t".normalize("NFD"))).toBe("Việt".normalize("NFC"))
  })
})

describe("khoảng trắng cuối khối", () => {
  it("mất dòng trống cuối không tính là sửa, sửa thật thì giữ lại", () => {
    expect(cleanRegion("abc", "abc\n")).toBeNull()
    const text = "<p>abc\n<p>def"
    expect(applyEdits(text, new Map([["3:7", "abcx"]]))).toBe("<p>abcx\n<p>def")
  })
})
