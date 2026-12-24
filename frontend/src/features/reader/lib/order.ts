import type { Thread } from "@/lib/types"

export type Positions = Record<string, number | null>

const byCreated = (a: Thread, b: Thread) => a.createdAt.localeCompare(b.createdAt)

/**
 * Thread đang mở: cả tài liệu trước, rồi theo vị trí, cuối cùng là orphan.
 * Thread chưa có vị trí (iframe chưa trả lời) xếp theo vị trí gốc và không bị coi là orphan.
 */
export function orderOpen(threads: Thread[], positions: Positions) {
  const whole: Thread[] = []
  const placed: { t: Thread; key: number }[] = []
  const orphans: Thread[] = []
  for (const t of threads) {
    if (!t.anchor) { whole.push(t); continue }
    const pos = positions[t.id]
    if (pos === null) orphans.push(t)
    else placed.push({ t, key: pos ?? t.anchor.start })
  }
  whole.sort(byCreated)
  placed.sort((a, b) => a.key - b.key || byCreated(a.t, b.t))
  orphans.sort((a, b) => (a.anchor?.start ?? 0) - (b.anchor?.start ?? 0) || byCreated(a, b))
  return { whole, placed: placed.map((p) => p.t), orphans }
}

/** Thread đã resolve: cả tài liệu trước, rồi theo vị trí bắt đầu của anchor gốc. */
export function orderResolved(threads: Thread[]): Thread[] {
  const whole = threads.filter((t) => !t.anchor).sort(byCreated)
  const anchored = threads.filter((t) => t.anchor).sort((a, b) => (a.anchor?.start ?? 0) - (b.anchor?.start ?? 0) || byCreated(a, b))
  return [...whole, ...anchored]
}
