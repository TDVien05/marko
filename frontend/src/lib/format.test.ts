import { describe, expect, it } from "vitest"
import { safeNext } from "./next"
import { codePointLength, randomId } from "./format"

describe("lib", () => {
  it("safeNext chỉ nhận đường dẫn nội bộ", () => {
    expect(safeNext("/p/1?x=2")).toBe("/p/1?x=2")
    for (const bad of ["//evil.com", "https://evil.com", "/\\evil", "/a//b", "javascript:1", "", null, "/a\nb"]) expect(safeNext(bad)).toBe("/")
  })
  it("đếm code point và tạo uuid", () => {
    expect(codePointLength("a😀b")).toBe(3)
    expect(randomId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })
})
