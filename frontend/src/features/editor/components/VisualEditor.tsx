import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react"
import { EditorContent, useEditor } from "@tiptap/react"
import type { Node as PMNode } from "@tiptap/pm/model"
import { toast } from "sonner"
import type { AnchorItem } from "@/features/reader/useViewerBridge"
import type { Positions } from "@/features/reader/lib/order"
import { createAnchor, trimOffsets } from "@/viewer/anchor"
import type { Anchor, HeadingInfo, Rect } from "@/viewer/protocol"
import { saveMarkdown, type OpenedDoc } from "../lib/blocks"
import { withImages } from "../lib/extensions"
import { cleanPastedHtml } from "../lib/paste"
import { setThreads, Threads, threadRange } from "../lib/threads"
import { EditorToolbar } from "./EditorToolbar"
import "../editor.css"

/** Những gì EditSurface gọi được ở trình sửa đang mở (Markdown hoặc HTML). */
export type Surface = {
  getContent: () => string
  /** Anchor theo chữ đang sửa, chưa đối chiếu với bản đã lưu. */
  rawAnchor: () => Anchor | null
  focusThread: (id: string) => void
  scrollToHeading: (id: string) => void
  clearSelection: () => void
  bounds: () => DOMRect | undefined
}

/** Trạng thái trình sửa báo lên. positions null: để EditSurface tính từ chữ của version đã lưu. */
export type Live = { ready: boolean; headings: HeadingInfo[]; activeHeading: string | null; positions: Positions | null; selection: Rect | null }
export const NOT_READY: Live = { ready: false, headings: [], activeHeading: null, positions: null, selection: null }

export type EditorLinks = {
  anchors: AnchorItem[]; activeId: string | null
  onThreadClick: (id: string) => void; onThreadHidden: (id: string) => void; onShortcut: () => void
  onLive: (live: Live) => void
}

const smooth = () => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth")

/** H1 đến H3, id là số thứ tự. */
function headingsOf(doc: PMNode): { list: HeadingInfo[]; at: number[] } {
  const list: HeadingInfo[] = []
  const at: number[] = []
  doc.descendants((n, pos) => {
    const level = Number(n.attrs.level)
    if (n.type.name !== "heading" || level > 3) return
    const text = n.textContent.replace(/\s+/g, " ").trim().slice(0, 200)
    if (!text) return
    list.push({ id: String(list.length), level: level as 1 | 2 | 3, text })
    at.push(pos)
  })
  return { list, at }
}

export function VisualEditor({ opened, images, disabled, onChange, ref, anchors, activeId, onThreadClick, onLive }: {
  opened: OpenedDoc; images: Record<string, string>; disabled: boolean; onChange: () => void; ref: Ref<Surface>
} & Pick<EditorLinks, "anchors" | "activeId" | "onThreadClick" | "onLive">) {
  const click = useRef(onThreadClick)
  useEffect(() => { click.current = onThreadClick })
  const exts = useMemo(() => [...withImages(images), Threads.configure({ onClick: (id: string) => click.current(id) })], [images])
  const scroller = useRef<HTMLDivElement>(null)
  const editor = useEditor({
    extensions: exts,
    content: opened.doc,
    editable: !disabled,
    onUpdate: onChange,
    editorProps: {
      attributes: { class: "doc-editor", role: "textbox", "aria-multiline": "true", "aria-label": "Nội dung tài liệu", id: "doc-editor", lang: "vi" },
      transformPastedHTML: cleanPastedHtml,
      // Thả file vào trang thì trình duyệt sẽ mở file đó và rời trình sửa.
      handleDrop: (_, e) => {
        if (!e.dataTransfer?.files.length) return false
        toast.info("Chưa chèn được ảnh khi sửa.")
        e.preventDefault()
        return true
      },
    },
  })
  // Khối không đổi được nhận ra bằng cách so với tài liệu lúc mở, trước mọi thay đổi.
  const [original] = useState(() => editor.state.doc)
  const [headings, setHeadings] = useState<HeadingInfo[]>(() => headingsOf(editor.state.doc).list)
  const [activeHeading, setActiveHeading] = useState<string | null>(null)
  const [selection, setSelection] = useState<Rect | null>(null)

  // Vùng chọn tính theo khung cuộn, như iframe ở trang đọc.
  useEffect(() => {
    let raf = 0
    const sync = () => {
      const { to, empty } = editor.state.selection
      const box = scroller.current?.getBoundingClientRect()
      let next: Rect | null = null
      if (!empty && box) {
        const c = editor.view.coordsAtPos(to)
        next = { top: c.top - box.top, left: c.left - box.left, width: 0, height: c.bottom - c.top }
      }
      setSelection((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next))
    }
    // Mục đang đọc: tiêu đề cuối cùng đã lên tới gần mép trên của khung.
    const syncHeading = () => {
      const top = scroller.current?.getBoundingClientRect().top
      if (top === undefined) return
      const i = headingsOf(editor.state.doc).at.findLastIndex((pos) => editor.view.coordsAtPos(pos + 1).top <= top + 80)
      setActiveHeading(i < 0 ? null : String(i))
    }
    const onDoc = () => {
      const next = headingsOf(editor.state.doc).list
      setHeadings((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next))
      sync()
      syncHeading()
    }
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; sync(); syncHeading() }) }
    syncHeading()
    editor.on("selectionUpdate", sync)
    editor.on("update", onDoc)
    const el = scroller.current
    el?.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      editor.off("selectionUpdate", sync)
      editor.off("update", onDoc)
      el?.removeEventListener("scroll", onScroll)
      cancelAnimationFrame(raf)
    }
  }, [editor])

  // Danh sách thread đổi thì tô lại; đang gõ tiếng Việt dở thì đợi gõ xong.
  useEffect(() => {
    const view = editor.view
    let waiting = false
    const apply = () => { waiting = !setThreads(view, anchors, activeId) }
    const onEnd = () => { window.setTimeout(() => { if (waiting) apply() }, 0) }
    apply()
    view.dom.addEventListener("compositionend", onEnd)
    return () => view.dom.removeEventListener("compositionend", onEnd)
  }, [editor, anchors, activeId])

  useEffect(() => { onLive({ ready: true, headings, activeHeading, positions: null, selection }) }, [headings, activeHeading, selection, onLive])

  useImperativeHandle(ref, () => ({
    getContent: () => saveMarkdown(opened, original, editor.state.doc),
    rawAnchor: () => {
      const { doc, selection: sel } = editor.state
      if (sel.empty) return null
      const text = doc.textBetween(0, doc.content.size, "\n", "\n")
      const start = doc.textBetween(0, sel.from, "\n", "\n").length
      const end = doc.textBetween(0, sel.to, "\n", "\n").length
      const t = trimOffsets(text, start, end)
      return createAnchor(text, t.start, t.end)
    },
    focusThread: (id) => {
      const r = threadRange(editor.state, id)
      const box = scroller.current
      if (!r || !box) { toast.info("Không tìm thấy đoạn này trong bản đang sửa. Hãy chuyển sang Xem."); return }
      // Chỉ cuộn: không đổi vùng chọn và không lấy focus khỏi chỗ người dùng đang gõ.
      const c = editor.view.coordsAtPos(r.from)
      const rect = box.getBoundingClientRect()
      box.scrollTo({ top: box.scrollTop + (c.top + c.bottom) / 2 - (rect.top + rect.height / 2), behavior: smooth() })
    },
    scrollToHeading: (id) => {
      const pos = headingsOf(editor.state.doc).at[Number(id)]
      const box = scroller.current
      if (pos === undefined || !box) return
      box.scrollTo({ top: box.scrollTop + editor.view.coordsAtPos(pos + 1).top - box.getBoundingClientRect().top - 8, behavior: smooth() })
    },
    clearSelection: () => { editor.commands.setTextSelection(editor.state.selection.to) },
    bounds: () => scroller.current?.getBoundingClientRect(),
  }), [editor, opened, original])

  return (
    <div className="flex h-full min-h-0 flex-col">
      <EditorToolbar editor={editor} disabled={disabled} />
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto bg-white" onClick={(e) => { if (e.target === e.currentTarget) editor.commands.focus("end") }}>
        <EditorContent editor={editor} />
      </div>
    </div>
  )
}
