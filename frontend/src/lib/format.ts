const rtf = new Intl.RelativeTimeFormat("vi", { numeric: "auto" })
const dtf = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short" })

const df = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium" })

export function formatDate(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? "" : df.format(d)
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? "" : dtf.format(d)
}

export function formatRelative(iso: string, now = Date.now()): string {
  const d = new Date(iso).getTime()
  if (Number.isNaN(d)) return ""
  const s = Math.round((d - now) / 1000)
  const abs = Math.abs(s)
  if (abs < 45) return "vừa xong"
  if (abs < 3600) return rtf.format(Math.round(s / 60), "minute")
  if (abs < 86400) return rtf.format(Math.round(s / 3600), "hour")
  if (abs < 86400 * 7) return rtf.format(Math.round(s / 86400), "day")
  return dtf.format(new Date(d))
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return "?"
  const first = Array.from(parts[0])[0]
  const last = parts.length > 1 ? Array.from(parts[parts.length - 1])[0] : ""
  return (first + last).toUpperCase()
}

export const codePointLength = (s: string) => Array.from(s).length

export function randomId(): string {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === "function") return c.randomUUID()
  // crypto.randomUUID chỉ có trong secure context; getRandomValues luôn có.
  const b = c.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
