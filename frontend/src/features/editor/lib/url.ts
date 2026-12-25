/** Link và ảnh chỉ nhận http, https, mailto, `#` và đường dẫn tương đối. */
export function isSafeUrl(url: string | null | undefined): boolean {
  if (!url) return false
  // Trình duyệt bỏ qua khoảng trắng và ký tự điều khiển trong scheme, nên bỏ chúng trước khi xét.
  const s = [...url].filter((c) => c.charCodeAt(0) > 32).join("")
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(s)
  return s !== "" && (!scheme || /^(https?|mailto)$/i.test(scheme[1]))
}

/** Người dùng hay gõ "vnexpress.net": thiếu https:// thì thành đường dẫn tương đối. */
export function completeUrl(input: string): string {
  const s = input.trim()
  if (/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(s)) return `mailto:${s}`
  return /^(www\.|[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|vn|net|org|io|dev|app|edu|gov)([/?#:]|$))/i.test(s) ? `https://${s}` : s
}
