import { collectText } from "@/viewer/anchor"

/** Bản render đã lưu của một version, chỉ dùng để lấy chữ và ảnh. `versionId` đi cùng `text` để không bao giờ ghép nhầm. */
export type Rendered = { versionId: string; text: string; images: Record<string, string> }

/** Khoá ảnh giống `imageKey` của server: bỏ `?#`, giải mã %, `\` thành `/`, lấy tên file cuối, NFC, chữ thường. */
export function imageKey(src: string): string {
  let s = src.split(/[?#]/)[0].trim()
  try { s = decodeURIComponent(s) } catch { /* giữ nguyên, như server */ }
  const parts: string[] = []
  for (const seg of s.replace(/\\/g, "/").split("/")) {
    if (seg === "" || seg === ".") continue
    if (seg === "..") parts.pop()
    else parts.push(seg)
  }
  return (parts[parts.length - 1] ?? ".").normalize("NFC").toLowerCase()
}

/**
 * HTML do server render được đọc bằng DOMParser: tài liệu trơ, không chạy script, không tải ảnh và không bao giờ gắn vào trang.
 * Chữ lấy bằng đúng hàm viewer dùng để tạo anchor.
 */
export function parseRendered(versionId: string, html: string): Rendered {
  const doc = new DOMParser().parseFromString(html, "text/html")
  const images: Record<string, string> = {}
  for (const img of Array.from(doc.querySelectorAll("img[data-marko-img]"))) {
    const key = img.getAttribute("data-marko-img")
    const src = img.getAttribute("src") ?? ""
    if (key && /^data:image\//i.test(src)) images[key] = src
  }
  return { versionId, text: collectText(doc.querySelector("[data-marko-root]") ?? doc.body).text, images }
}
