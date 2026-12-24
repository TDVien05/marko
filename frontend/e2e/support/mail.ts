import { expect } from "@playwright/test"
import { MAILPIT_URL } from "./env"

type MailSummary = { ID: string; Subject: string; To: { Address: string }[]; Created: string }

// Chỉ đọc mail qua API Mailpit, lọc theo người nhận. Không xoá mail nào.
async function listFor(email: string): Promise<MailSummary[]> {
  const res = await fetch(`${MAILPIT_URL}/api/v1/search?limit=200&query=${encodeURIComponent(`to:${email}`)}`)
  if (!res.ok) throw new Error(`Mailpit trả về ${res.status}`)
  const body = (await res.json()) as { messages: MailSummary[] }
  const target = email.toLowerCase()
  return body.messages
    .filter((m) => m.To.some((t) => t.Address.toLowerCase() === target))
    .sort((a, b) => b.Created.localeCompare(a.Created))
}

async function textOf(id: string): Promise<string> {
  const res = await fetch(`${MAILPIT_URL}/api/v1/message/${id}`)
  if (!res.ok) throw new Error(`Mailpit message trả về ${res.status}`)
  return ((await res.json()) as { Text?: string }).Text ?? ""
}

/** Đợi mail có subject khớp tới email, lấy link đầu tiên khớp pattern (mail mới nhất trước). */
export async function waitForLink(email: string, subject: string, pattern: RegExp, timeout = 20_000): Promise<string> {
  let found: string | null = null
  await expect.poll(async () => {
    for (const m of await listFor(email)) {
      if (!m.Subject.includes(subject)) continue
      const match = (await textOf(m.ID)).match(pattern)
      if (match) {
        found = match[1]
        return found
      }
    }
    return null
  }, { timeout, intervals: [400, 800, 1500] }).not.toBeNull()
  return found as unknown as string
}

/** Đếm mail tới email có nội dung chứa needle (ví dụ thread id trong link). */
export async function countMailsContaining(email: string, needle: string): Promise<number> {
  let n = 0
  for (const m of await listFor(email)) if ((await textOf(m.ID)).includes(needle)) n++
  return n
}
