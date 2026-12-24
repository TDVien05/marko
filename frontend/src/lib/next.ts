/** `next` chỉ nhận đường dẫn nội bộ: bắt đầu bằng đúng một `/`, không có `//`, `\` hay ký tự điều khiển. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.includes("//") || next.includes("\\")) return "/"
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(next)) return "/"
  return next
}

export function loginUrl(next: string, email?: string): string {
  const p = new URLSearchParams()
  if (next && next !== "/") p.set("next", next)
  if (email) p.set("email", email)
  const q = p.toString()
  return q ? `/login?${q}` : "/login"
}
