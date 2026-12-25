import type { Anchor } from "@/lib/types"
import { randomId } from "@/lib/format"

export type MentionRef = { id: string; name: string }

/** Bản nháp lưu trong localStorage theo người dùng + tài liệu + thread. */
export type Draft = {
  text: string
  mentions: MentionRef[]
  /** ID tạo một lần và giữ cho tới khi gửi thành công, để gửi lại không tạo trùng. */
  ids: { thread: string; comment: string }
  /** Chữ ký nội dung của lần gửi gần nhất. Nội dung đổi thì phải đổi ID. */
  sentSig: string | null
  /** Chỉ có ở bản nháp thread mới. */
  anchor?: Anchor | null
  versionId?: string
}

export const NEW_SLOT = "new"
const key = (userId: string, docId: string, slot: string) => `marko:draft:${userId}:${docId}:${slot}`

function isDraft(v: unknown): v is Draft {
  if (typeof v !== "object" || v === null) return false
  const d = v as Draft
  return typeof d.text === "string" && Array.isArray(d.mentions) && typeof d.ids?.thread === "string" && typeof d.ids?.comment === "string"
}

export function loadDraft(userId: string, docId: string, slot: string): Draft | null {
  try {
    const raw = localStorage.getItem(key(userId, docId, slot))
    if (!raw) return null
    const v: unknown = JSON.parse(raw)
    if (!isDraft(v)) return null
    // Bản chưa từng gửi mà hai tab cùng mở thì không được chung ID, nếu không server coi lần gửi thứ hai là gửi lại và bỏ qua.
    return v.sentSig ? v : { ...v, ids: { thread: randomId(), comment: randomId() } }
  } catch {
    return null
  }
}

export function saveDraft(userId: string, docId: string, slot: string, d: Draft) {
  try {
    localStorage.setItem(key(userId, docId, slot), JSON.stringify(d))
  } catch { /* hết dung lượng hoặc bị chặn: bỏ qua */ }
}

export function clearDraft(userId: string, docId: string, slot: string) {
  try { localStorage.removeItem(key(userId, docId, slot)) } catch { /* bỏ qua */ }
}

export function newDraft(extra: Partial<Draft> = {}): Draft {
  return { text: "", mentions: [], ids: { thread: randomId(), comment: randomId() }, sentSig: null, ...extra }
}

/** Chỉ gửi mention còn xuất hiện trong nội dung. Xét tên dài trước để "@An Bình" không bị tính là "@An". */
export function activeMentionIds(text: string, mentions: MentionRef[]): string[] {
  const out = new Set<string>()
  let rest = text
  for (const m of [...mentions].sort((a, b) => b.name.length - a.name.length)) {
    const parts = rest.split(`@${m.name}`)
    let kept = parts[0]
    for (const after of parts.slice(1)) {
      if (/^[\p{L}\p{M}\p{N}]/u.test(after)) kept += `@${m.name}${after}` // là phần đầu của một tên khác
      else { out.add(m.id); kept += `\n${after}` }
    }
    rest = kept
  }
  // Hai người trùng tên: giữ cả hai như người dùng đã chọn.
  return mentions.filter((m, i) => mentions.findIndex((x) => x.id === m.id) === i && (out.has(m.id) || mentions.some((x) => x.name === m.name && out.has(x.id)))).map((m) => m.id)
}
