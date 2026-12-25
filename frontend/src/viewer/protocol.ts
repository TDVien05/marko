// Định nghĩa kiểu message duy nhất giữa viewer (trong iframe) và trang đọc (cha).
// Chỉ chứa kiểu và hằng số, không import gì khác để viewer.js gọn.

export type Anchor = { exact: string; prefix: string; suffix: string; start: number; end: number }

/** Toạ độ viewport của iframe. */
export type Rect = { top: number; left: number; width: number; height: number }

export type HeadingInfo = { id: string; level: 1 | 2 | 3; text: string }

export type ResolvedResult = { id: string; start: number | null }

/** null: không dùng được (chữ đã đậm sẵn, như tiêu đề). */
export type EditState = { bold: boolean | null; italic: boolean | null; link: string | null }

export type EditViewerMessage =
  | { type: "marko:edit"; id: string; html: string }
  | { type: "marko:edit-state"; state: EditState | null; undo: boolean; redo: boolean } // state null: con trỏ ngoài khối
  | { type: "marko:edit-shortcut"; key: "link" | "save" }

export type EditCommand = { type: "marko:edit-command"; command: "bold" | "italic" | "undo" | "redo" | "link"; href: string } // link + "" = bỏ link

export type ViewerMessage =
  | { type: "marko:ready"; headings: HeadingInfo[] }
  | { type: "marko:selection"; selection: { anchor: Anchor; rect: Rect } | null }
  | { type: "marko:anchors-resolved"; results: ResolvedResult[] }
  | { type: "marko:thread-click"; id: string }
  | { type: "marko:thread-hidden"; id: string }
  | { type: "marko:active-heading"; id: string | null }
  | { type: "marko:comment-shortcut" }
  | EditViewerMessage

export type ParentMessage =
  | { type: "marko:set-anchors"; anchors: { id: string; anchor: Anchor }[]; activeId: string | null }
  | { type: "marko:focus-thread"; id: string }
  | { type: "marko:scroll-to-heading"; id: string }
  | EditCommand

export const DRAFT_ID = "draft"

export const LIMITS = {
  maxHeadings: 500,
  headingText: 200,
  idLength: 100,
  anchorExact: 2000,
  anchorContext: 64,
  maxAnchors: 501, // 500 thread + bản nháp
  editHtml: 4 * 1024 * 1024, // nội dung một khối sửa tại chỗ
  href: 2048,
} as const
