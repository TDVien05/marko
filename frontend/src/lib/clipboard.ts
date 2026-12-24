/** Sao chép văn bản. Dùng Clipboard API khi có, không thì textarea + execCommand. */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch { /* thử cách dự phòng */ }
  const ta = document.createElement("textarea")
  ta.value = text
  ta.setAttribute("readonly", "")
  ta.style.cssText = "position:fixed;top:0;left:-9999px;opacity:0"
  const prev = document.activeElement as HTMLElement | null
  document.body.appendChild(ta)
  ta.select()
  let ok: boolean
  try { ok = document.execCommand("copy") } catch { ok = false }
  ta.remove()
  prev?.focus?.()
  return ok
}
