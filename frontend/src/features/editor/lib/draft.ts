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
