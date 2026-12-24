import { useCallback, useEffect, useRef, useState } from "react"
import { clearDraft, loadDraft, saveDraft, type Draft } from "./lib/drafts"

/** Bản nháp trong state, tự ghi vào localStorage mỗi khi đổi. */
export function useDraft(userId: string, docId: string, slot: string) {
  const [draft, setDraft] = useState<Draft | null>(() => loadDraft(userId, docId, slot))
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    if (draft && draft.text.trim() !== "") saveDraft(userId, docId, slot, draft)
    else clearDraft(userId, docId, slot)
  }, [draft, userId, docId, slot])
  const clear = useCallback(() => { clearDraft(userId, docId, slot); setDraft(null) }, [userId, docId, slot])
  return { draft, setDraft, clear }
}
