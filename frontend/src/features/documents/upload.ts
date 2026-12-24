import { ApiError } from "@/lib/api"
import type { Warning } from "@/lib/types"

export const MAX_FILES = 10
export const MAX_BYTES = 2 * 1024 * 1024
export const ACCEPT = ".md,.markdown,.html,.htm"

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

export function warningText(w: Warning): string {
  switch (w.code) {
    case "RELATIVE_IMAGES": return `${w.count} ảnh dùng đường dẫn tương đối nên không hiển thị được`
    case "RELATIVE_ASSETS": return `${w.count} script hoặc CSS dùng đường dẫn tương đối nên không tải được`
    case "SCRIPTS_REMOVED": return `${w.count} script trong Markdown đã bị loại bỏ`
  }
}
