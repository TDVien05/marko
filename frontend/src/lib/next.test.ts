import { describe, expect, it } from "vitest"
import { loginUrl, safeNext } from "./next"

describe("safeNext: chỉ nhận đường dẫn nội bộ", () => {
  it("giữ nguyên đường dẫn nội bộ hợp lệ, kể cả query và hash", () => {
    expect(safeNext("/")).toBe("/")
    expect(safeNext("/p/1/d/2?thread=3")).toBe("/p/1/d/2?thread=3")
    expect(safeNext("/p/abc#muc-1")).toBe("/p/abc#muc-1")
    expect(safeNext("/p/x/d/y?v=2&thread=z")).toBe("/p/x/d/y?v=2&thread=z")
  })

  it("rỗng hoặc thiếu thì về /", () => {
    expect(safeNext(null)).toBe("/")
    expect(safeNext(undefined)).toBe("/")
    expect(safeNext("")).toBe("/")
  })

  it("URL tuyệt đối và scheme khác thì về /", () => {
    for (const v of ["https://evil.example", "http://evil.example/x", "HTTPS://evil.example", "javascript:alert(1)", "data:text/html,<h1>x</h1>", "mailto:a@b.c", "ftp://x"]) {
      expect(safeNext(v)).toBe("/")
    }
  })

  it("protocol-relative và biến thể có //, \\ thì về /", () => {
    for (const v of ["//evil.example", "///evil.example", "/\\evil.example", "/\\/evil.example", "\\\\evil.example", "/a//b", "/a/\\b"]) {
      expect(safeNext(v)).toBe("/")
    }
  })

  it("khoảng trắng hoặc ký tự điều khiển đứng trước làm mất dấu / đầu thì về /", () => {
    for (const v of [" //evil.example", "\t//evil.example", " /p/1", "\n/p/1", "\r\n/x"]) {
      expect(safeNext(v)).toBe("/")
    }
  })

  it("ký tự điều khiển, NUL và DEL trong đường dẫn thì về /", () => {
    for (const v of ["/\u0000", "/a\u0001b", "/a\u001fb", "/a\u007fb", "/x\r\nLocation: https://evil.example", "/a\tb"]) {
      expect(safeNext(v)).toBe("/")
    }
  })

  it("dấu / Unicode thay cho / ASCII không được coi là đường dẫn", () => {
    expect(safeNext("／／evil.example")).toBe("/")
    expect(safeNext("⁄⁄evil.example")).toBe("/")
  })

  it("chuỗi mã hoá giữ nguyên dưới dạng đường dẫn nội bộ, không thành URL ngoài", () => {
    // Trình duyệt coi đây là đường dẫn tương đối nội bộ, không chuyển hướng đi đâu.
    expect(safeNext("/%2F%2Fevil.example")).toBe("/%2F%2Fevil.example")
    expect(safeNext("/%5Cevil.example")).toBe("/%5Cevil.example")
  })
})

describe("loginUrl", () => {
  it("không có next thì không đặt tham số next", () => {
    expect(loginUrl("/")).toBe("/login")
    expect(loginUrl("")).toBe("/login")
  })
  it("mã hoá next và email trong query", () => {
    const u = new URL(loginUrl("/invite/abc?x=1&y=2", "a+b@example.test"), "http://localhost")
    expect(u.pathname).toBe("/login")
    expect(u.searchParams.get("next")).toBe("/invite/abc?x=1&y=2")
    expect(u.searchParams.get("email")).toBe("a+b@example.test")
  })
  it("next độc hại vẫn nằm trong query, không thành đích chuyển hướng", () => {
    const u = new URL(loginUrl("//evil.example", "x@y.test"), "http://localhost")
    expect(u.origin).toBe("http://localhost")
    expect(u.pathname).toBe("/login")
    expect(u.searchParams.get("next")).toBe("//evil.example")
  })
})
