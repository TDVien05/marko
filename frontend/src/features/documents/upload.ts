import { ApiError } from "@/lib/api"
import type { Warning } from "@/lib/types"

export const MAX_FILES = 10
export const MAX_BYTES = 2 * 1024 * 1024
export const ACCEPT = ".md,.markdown,.html,.htm"
export const MAX_IMAGES = 50
export const IMAGE_ACCEPT = ".png,.jpg,.jpeg,.gif,.webp"

export const isImage = (f: File) => /\.(png|jpe?g|gif|webp)$/i.test(f.name)
/** Khoá so tên ảnh, khớp với server: NFC, chữ thường. */
export const imageKey = (name: string) => name.normalize("NFC").toLowerCase()

export function validateImage(f: File): string | null {
  if (!isImage(f)) return "Chỉ nhận ảnh .png, .jpg, .jpeg, .gif, .webp"
  if (f.size === 0) return "File rỗng"
  if (f.size > MAX_BYTES) return "Ảnh lớn hơn 2 MB"
  return null
}

export function validateFile(f: File): string | null {
  if (!/\.(md|markdown|html|htm)$/i.test(f.name)) return "Chỉ nhận file .md, .markdown, .html, .htm"
  if (f.size === 0) return "File rỗng"
  if (f.size > MAX_BYTES) return "File lớn hơn 2 MB"
  return null
}

export function uploadErrorText(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case "FILE_TOO_LARGE": return "File lớn hơn 2 MB"
      case "UNSUPPORTED_FILE": return "File không được hỗ trợ. Chỉ nhận .md, .markdown, .html, .htm mã hoá UTF-8"
      case "EMPTY_DOCUMENT": return "File không có nội dung hiển thị"
      case "FORMAT_MISMATCH": return "Version mới phải cùng loại với tài liệu (Markdown hoặc HTML)"
      case "RATE_LIMITED": return "Upload quá nhiều lần. Hãy thử lại sau"
      default: return e.message
    }
  }
  return "Upload không thành công"
}

function nameList(w: Warning): string {
  const shown = (w.names ?? []).slice(0, 5)
  if (!shown.length) return ""
  const more = w.count - shown.length
  return `: ${shown.join(", ")}${more > 0 ? ` và ${more} ảnh khác` : ""}`
}

export function warningText(w: Warning): string {
  switch (w.code) {
    case "RELATIVE_IMAGES": return `${w.count} ảnh chưa có${nameList(w)}`
    case "DUPLICATE_IMAGES": return `${w.count} ảnh trùng tên ở nhiều thư mục${nameList(w)}. Hãy đổi tên một ảnh rồi upload lại tài liệu`
    case "RELATIVE_ASSETS": return `${w.count} script hoặc CSS dùng đường dẫn tương đối nên không tải được`
    case "SCRIPTS_REMOVED": return `${w.count} script trong Markdown đã bị loại bỏ`
  }
}
