import { describe, expect, it } from "vitest"
import type { Thread } from "@/lib/types"
import { orderOpen, orderResolved } from "./order"

const t = (id: string, start: number | null, createdAt = "2026-01-01T00:00:00Z"): Thread => ({
  id, versionId: "v", versionNumber: 1, resolvedAt: null, resolvedBy: null, createdAt, comments: [],
  anchor: start === null ? null : { exact: "x", prefix: "", suffix: "", start, end: start + 1 },
})

describe("order", () => {
  it("cả tài liệu, vị trí, orphan; chưa có vị trí thì không là orphan", () => {
    const r = orderOpen([t("a", 50), t("b", null), t("c", 10), t("d", 5), t("e", 7)], { a: 20, c: null, d: null })
    expect(r.whole.map((x) => x.id)).toEqual(["b"])
    expect(r.placed.map((x) => x.id)).toEqual(["e", "a"])
    expect(r.orphans.map((x) => x.id)).toEqual(["d", "c"])
  })
  it("resolved theo anchor gốc", () => {
    expect(orderResolved([t("a", 9), t("b", null), t("c", 2)]).map((x) => x.id)).toEqual(["b", "c", "a"])
  })
})

describe("order: trường hợp biên", () => {
  it("thread cả tài liệu luôn đứng đầu, kể cả khi có vị trí khác", () => {
    const whole = { ...t("w", null, "2026-03-01T00:00:00Z") }
    const r = orderOpen([t("a", 0), whole], { a: 0 })
    expect(r.whole.map((x) => x.id)).toEqual(["w"])
    expect(r.placed.map((x) => x.id)).toEqual(["a"])
  })
  it("vị trí 0 đứng trước, vị trí bằng nhau thì theo thời gian tạo", () => {
    const r = orderOpen(
      [t("late", 4, "2026-02-01T00:00:00Z"), t("early", 4, "2026-01-01T00:00:00Z"), t("zero", 9)],
      { late: 4, early: 4, zero: 0 },
    )
    expect(r.placed.map((x) => x.id)).toEqual(["zero", "early", "late"])
  })
  it("thread chưa có trong map vị trí dùng anchor.start và không thành orphan", () => {
    const r = orderOpen([t("a", 30), t("b", 10)], {})
    expect(r.placed.map((x) => x.id)).toEqual(["b", "a"])
    expect(r.orphans).toEqual([])
  })
  it("orphan xếp theo vị trí gốc, không lẫn vào placed", () => {
    const r = orderOpen([t("x", 50), t("y", 5), t("z", 1)], { x: null, y: null, z: 2 })
    expect(r.orphans.map((x) => x.id)).toEqual(["y", "x"])
    expect(r.placed.map((x) => x.id)).toEqual(["z"])
  })
  it("danh sách rỗng và không có anchor", () => {
    expect(orderOpen([], {})).toEqual({ whole: [], placed: [], orphans: [] })
    expect(orderResolved([])).toEqual([])
    expect(orderResolved([t("w", null)]).map((x) => x.id)).toEqual(["w"])
  })
  it("resolved có cùng vị trí gốc thì theo thời gian tạo", () => {
    expect(orderResolved([t("b", 4, "2026-02-01T00:00:00Z"), t("a", 4, "2026-01-01T00:00:00Z")]).map((x) => x.id)).toEqual(["a", "b"])
  })
})
