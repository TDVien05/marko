import type { DocDetail } from "@/lib/types"

export type EditDraft = { content: string; baseVersionId: string }

const key = (userId: string, docId: string) => `marko:edit:${userId}:${docId}`

export function loadEditDraft(userId: string, docId: string): EditDraft | null {
  try {
    const v = JSON.parse(localStorage.getItem(key(userId, docId)) ?? "null") as EditDraft | null
    return v && typeof v.content === "string" && typeof v.baseVersionId === "string" ? v : null
  } catch {
    return null
  }
}

/** Trả false khi hết dung lượng hoặc trình duyệt chặn, để màn hình báo "Chưa lưu được nháp". */
export function saveEditDraft(userId: string, docId: string, d: EditDraft): boolean {
  try {
    localStorage.setItem(key(userId, docId), JSON.stringify(d))
    return true
  } catch {
    return false
  }
}

export function clearEditDraft(userId: string, docId: string) {
  try { localStorage.removeItem(key(userId, docId)) } catch { /* bị chặn thì cũng không có nháp nào */ }
}

/** Có nháp trên máy mà còn mở lại được (version nền của nháp vẫn còn). */
export function hasEditDraft(userId: string, doc: DocDetail): boolean {
  const d = loadEditDraft(userId, doc.id)
  return !!d && doc.versions.some((v) => v.id === d.baseVersionId)
}
