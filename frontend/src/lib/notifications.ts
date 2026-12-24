import type { Notification } from "./types"

export const DELETED_USER = "Người dùng đã xoá"

/** Thông báo chưa đọc cần đánh dấu khi đang mở tài liệu `docId`: thread `readId` và version không mới hơn bản đang xem. */
export function idsToRead(items: Notification[], docId: string, readId: string | null, pinNumber: number): string[] {
  return items
    .filter((n) => !n.read && n.documentId === docId
      && ((readId !== null && n.threadId === readId) || (n.kind === "version" && n.versionNumber !== null && n.versionNumber <= pinNumber)))
    .map((n) => n.id)
}

export function notificationText(n: Notification): string {
  const who = n.actor?.name ?? DELETED_USER
  switch (n.kind) {
    case "mention": return `${who} đã nhắc bạn trong một comment`
    case "reply": return `${who} đã trả lời trong thread bạn tham gia`
    case "thread": return `${who} đã mở thread mới trên tài liệu bạn upload`
    case "version": return `${who} đã upload version ${n.versionNumber} của tài liệu bạn đã comment`
  }
}

export function notificationPath(n: Notification): string {
  const base = `/p/${n.projectId}/d/${n.documentId}`
  if (n.kind === "version") return n.versionNumber !== null ? `${base}?v=${n.versionNumber}` : base
  return n.threadId ? `${base}?thread=${n.threadId}` : base
}
