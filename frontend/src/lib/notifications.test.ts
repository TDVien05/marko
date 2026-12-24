import { describe, expect, it } from "vitest"
import type { Notification, NotificationKind } from "./types"
import { DELETED_USER, idsToRead, notificationPath, notificationText } from "./notifications"

const DOC = "doc-1"
const PROJECT = "proj-1"

function note(over: Partial<Notification> = {}): Notification {
  return {
    id: "n-1", kind: "reply", projectId: PROJECT, projectName: "Dự án", documentId: DOC, documentTitle: "Báo cáo",
    threadId: "t-1", versionNumber: null,
    actor: { id: "u-2", name: "Bình", avatarUrl: null },
    excerpt: "Đoạn trích", createdAt: "2026-01-01T00:00:00.000001Z", read: false,
    ...over,
  }
}

describe("idsToRead", () => {
  it("đánh dấu thông báo chưa đọc của đúng thread đang mở trong đúng tài liệu", () => {
    const items = [
      note({ id: "a", threadId: "t-1" }),
      note({ id: "b", threadId: "t-2" }),
      note({ id: "c", threadId: "t-1", documentId: "doc-khac" }),
      note({ id: "d", threadId: "t-1", read: true }),
    ]
    expect(idsToRead(items, DOC, "t-1", 0)).toEqual(["a"])
  })

  it("version chỉ đánh dấu khi không mới hơn bản đang xem", () => {
    const items = [
      note({ id: "v1", kind: "version", threadId: null, versionNumber: 1 }),
      note({ id: "v2", kind: "version", threadId: null, versionNumber: 2 }),
      note({ id: "v3", kind: "version", threadId: null, versionNumber: 3 }),
    ]
    expect(idsToRead(items, DOC, null, 2)).toEqual(["v1", "v2"])
    expect(idsToRead(items, DOC, null, 3)).toEqual(["v1", "v2", "v3"])
  })

  it("không có readId thì không đánh dấu thread nào, chỉ version", () => {
    const items = [
      note({ id: "a", threadId: "t-1" }),
      note({ id: "v", kind: "version", threadId: null, versionNumber: 1 }),
    ]
    expect(idsToRead(items, DOC, null, 5)).toEqual(["v"])
  })

  it("version của tài liệu khác không bị đánh dấu", () => {
    const items = [note({ id: "v", kind: "version", threadId: null, versionNumber: 1, documentId: "doc-khac" })]
    expect(idsToRead(items, DOC, null, 9)).toEqual([])
  })
})

describe("notificationText", () => {
  const kinds: NotificationKind[] = ["mention", "reply", "thread", "version"]
  it("mỗi kind có câu riêng, có tên người thực hiện", () => {
    const texts = kinds.map((kind) => notificationText(note({ kind, versionNumber: kind === "version" ? 4 : null })))
    expect(texts).toEqual([
      "Bình đã nhắc bạn trong một comment",
      "Bình đã trả lời trong thread bạn tham gia",
      "Bình đã mở thread mới trên tài liệu bạn upload",
      "Bình đã upload version 4 của tài liệu bạn đã comment",
    ])
  })

  it("actor null (tài khoản đã xoá) dùng tên thay thế", () => {
    for (const kind of kinds) {
      expect(notificationText(note({ kind, actor: null, versionNumber: 1 }))).toContain(DELETED_USER)
    }
    expect(DELETED_USER).toBe("Người dùng đã xoá")
  })
})

describe("notificationPath", () => {
  it("thread đi tới đúng thread", () => {
    expect(notificationPath(note({ threadId: "t-9" }))).toBe(`/p/${PROJECT}/d/${DOC}?thread=t-9`)
  })

  it("version đi tới đúng số version, không có số thì về tài liệu", () => {
    expect(notificationPath(note({ kind: "version", threadId: null, versionNumber: 3 }))).toBe(`/p/${PROJECT}/d/${DOC}?v=3`)
    expect(notificationPath(note({ kind: "version", threadId: null, versionNumber: null }))).toBe(`/p/${PROJECT}/d/${DOC}`)
  })

  it("thông báo không có thread thì về tài liệu", () => {
    expect(notificationPath(note({ threadId: null }))).toBe(`/p/${PROJECT}/d/${DOC}`)
  })
})
