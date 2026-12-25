// Kiểu dữ liệu API, khớp docs/ARCHITECTURE.md mục 4.
import type { Anchor } from "@/viewer/protocol"

export type { Anchor }
export type Role = "admin" | "member"
export type User = { id: string; email: string; name: string; avatarUrl: string | null }
export type Person = { id: string; name: string; avatarUrl: string | null }
export type Project = {
  id: string; name: string; description: string; role: Role; emailEnabled: boolean
  memberCount: number; documentCount: number; updatedAt: string
}
export type Member = Person & { email: string; role: Role; joinedAt: string }
export type Invitation = {
  id: string; email: string; role: Role; invitedBy: Person | null
  expiresAt: string; expired: boolean; sendFailed: boolean; declined: boolean; createdAt: string
}
export type Doc = {
  id: string; projectId: string; title: string; format: "markdown" | "html"
  openThreadCount: number; latestVersion: number
  updatedBy: Person | null; updatedAt: string
}
export type Version = { id: string; number: number; filename: string; uploadedBy: Person | null; createdAt: string }
export type DocRole = "viewer" | "commenter" | "editor" | "owner"
export type ShareRole = "viewer" | "commenter" | "editor"
export type LinkRole = "restricted" | ShareRole
export type DocDetail = Doc & {
  versions: Version[] // người xem: đúng một phần tử, bản mới nhất
  role: DocRole
  canShare: boolean
  linkRole: LinkRole
  project: { id: string; name: string } | null // null khi người gọi không phải thành viên project
}
export type Share = { email: string; role: ShareRole; person: Person | null; sendFailed: boolean; createdAt: string }
export type Sharing = {
  linkRole: LinkRole
  members: (Person & { role: "owner" | "commenter" })[]
  shares: Share[]
}
export type ShareResult = { email: string; status: "sent" | "invalid" | "already_member" | "send_failed" }
export type SharedDoc = {
  id: string; projectId: string; title: string; format: "markdown" | "html"
  role: DocRole; sharedBy: Person | null; sharedAt: string; updatedAt: string
}
export type Warning = {
  code: "RELATIVE_IMAGES" | "DUPLICATE_IMAGES" | "RELATIVE_ASSETS" | "SCRIPTS_REMOVED"
  count: number
  names?: string[] // chỉ hai mã ảnh: tên file cuối, tối đa 50
}
export type Comment = {
  id: string; author: Person | null; body: string
  mentions: Person[]; createdAt: string; editedAt: string | null; deleted: boolean
}
export type Thread = {
  id: string; versionId: string; versionNumber: number; anchor: Anchor | null
  resolvedAt: string | null; resolvedBy: Person | null; createdAt: string; comments: Comment[]
}
export type ThreadsResponse = { latestVersion: number; threads: Thread[] }
export type InvitePreview =
  | { status: "login_required"; email: string }
  | { status: "wrong_email"; maskedEmail: string }
  | { status: "ready"; projectName: string; inviterName: string | null; role: Role }
  | { status: "already_member"; projectId: string }
export type InviteResult = { email: string; status: "sent" | "invalid" | "already_member" | "send_failed" }
export type ProjectRef = { id: string; name: string }
export type AccountDeletion = { blocking: ProjectRef[]; deleting: ProjectRef[] }
export type MyInvitation = { id: string; projectName: string; inviterName: string | null; role: Role; expiresAt: string }
export type NotificationKind = "mention" | "reply" | "thread" | "version"
export type Notification = {
  id: string; kind: NotificationKind
  projectId: string; projectName: string; documentId: string; documentTitle: string
  threadId: string | null // null khi kind = "version"
  versionNumber: number | null // chỉ có khi kind = "version"
  actor: Person | null // null: tài khoản đã xoá
  excerpt: string; createdAt: string; read: boolean
}
export type NotificationList = { unread: number; items: Notification[] }
