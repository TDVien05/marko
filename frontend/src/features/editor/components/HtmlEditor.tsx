import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react"
import { useQuery } from "@tanstack/react-query"
import { Bold, Italic, Redo2, Undo2 } from "lucide-react"
import { toast } from "sonner"
import { Spinner } from "@/components/ui/spinner"
import { Separator } from "@/components/ui/separator"
import { uploadErrorText } from "@/features/documents/upload"
import { useViewerBridge } from "@/features/reader/useViewerBridge"
import { randomId } from "@/lib/format"
import type { EditViewerMessage } from "@/viewer/protocol"
import { createPreview } from "../api"
import { applyEdits, normalizeSource } from "../lib/html"
import { completeUrl } from "../lib/url"
import { keys, LinkButton, ToolButton } from "./EditorToolbar"
import { RenderFrame } from "./PreviewFrame"
import { NOT_READY, type EditorLinks, type Surface } from "./VisualEditor"

type Bar = { state: { bold: boolean | null; italic: boolean | null; link: string | null } | null; undo: boolean; redo: boolean }

type Frame = Omit<Surface, "getContent">
type FrameProps = EditorLinks & {
  previewId: string; regions: Set<string>; disabled: boolean; more: React.ReactNode; ref: Ref<Frame>
  onEdit: (id: string, html: string) => void; onSaveKey: () => void; onGone: () => void; onReload: () => void
}

/** Một lần tải iframe sửa. Đổi trang (key mới) là dựng lại cả cầu nối, nên trạng thái nút không dính từ trang cũ. */
function EditFrame({ previewId, regions, disabled, more, ref, anchors, activeId, onThreadClick, onThreadHidden, onShortcut, onLive, onEdit, onSaveKey, onGone, onReload }: FrameProps) {
  const [bar, setBar] = useState<Bar>({ state: null, undo: false, redo: false })
  const [linkOpen, setLinkOpen] = useState(false)

  const onMessage = (m: EditViewerMessage) => {
    if (m.type === "marko:edit") { if (regions.has(m.id)) onEdit(m.id, m.html) }
    else if (m.type === "marko:edit-state") setBar({ state: m.state, undo: m.undo, redo: m.redo })
    else if (m.key === "save") onSaveKey()
    else if (bar.state) setLinkOpen(true)
  }
  const bridge = useViewerBridge({ anchors, activeId, onThreadClick, onThreadHidden, onShortcut, onEdit: onMessage })
  const { positions, focusThread, scrollToHeading, post, iframeRef, ready, headings, activeHeading, selection, setSelection } = bridge
  const focus = () => iframeRef.current?.focus()
  const run = (command: "bold" | "italic" | "undo" | "redo") => { focus(); post({ type: "marko:edit-command", command, href: "" }) }
  const link = (href: string) => { focus(); post({ type: "marko:edit-command", command: "link", href }) }

  useEffect(() => { onLive({ ready, headings, activeHeading, positions, selection: selection?.rect ?? null }) }, [ready, headings, activeHeading, positions, selection, onLive])
  useEffect(() => () => onLive(NOT_READY), [onLive])

  useImperativeHandle(ref, () => ({
    rawAnchor: () => selection?.anchor ?? null,
    focusThread: (id) => {
      if (positions[id] === null) toast.info("Không tìm thấy đoạn này trong bản đang sửa. Hãy chuyển sang Xem.")
      else focusThread(id)
    },
    scrollToHeading,
    clearSelection: () => setSelection(null),
    bounds: () => iframeRef.current?.getBoundingClientRect(),
  }), [selection, positions, focusThread, scrollToHeading, setSelection, iframeRef])

  const off = disabled || !bar.state
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div role="group" aria-label="Định dạng" className="flex shrink-0 items-center gap-0.5 border-b bg-background px-2 py-1">
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto p-1 [scrollbar-width:none] pointer-coarse:[&_button]:min-h-11 pointer-coarse:[&_button]:min-w-11">
          <ToolButton label="Đậm" hint={keys("B")} icon={<Bold aria-hidden />} active={!!bar.state?.bold} off={off || bar.state?.bold === null} onClick={() => run("bold")} />
          <ToolButton label="Nghiêng" hint={keys("I")} icon={<Italic aria-hidden />} active={!!bar.state?.italic} off={off || bar.state?.italic === null} onClick={() => run("italic")} />
          <LinkButton active={bar.state?.link != null} disabled={off} open={linkOpen} onOpenChange={setLinkOpen} getHref={() => bar.state?.link ?? ""}
            onSet={(href) => link(completeUrl(href))} onUnset={() => link("")} refocus={focus} />
          <Separator orientation="vertical" className="mx-1 data-[orientation=vertical]:h-5" />
          <ToolButton label="Hoàn tác" hint={keys("Z")} icon={<Undo2 aria-hidden />} active={false} off={disabled || !bar.undo} onClick={() => run("undo")} />
          <ToolButton label="Làm lại" hint={keys("Shift+Z")} icon={<Redo2 aria-hidden />} active={false} off={disabled || !bar.redo} onClick={() => run("redo")} />
        </div>
        {more}
      </div>
      {/* inert: đang lưu thì iframe không nhận chuột và bàn phím, khỏi cần message. */}
      <div className="flex min-h-0 flex-1 flex-col" inert={disabled}>
        <RenderFrame bridge={bridge} id={previewId} title="Nội dung tài liệu" frameId="doc-editor" onGone={onGone} onReload={onReload} />
      </div>
    </div>
  )
}

export function HtmlEditor({ docId, text, fileOf, disabled, onChange, onSaveKey, onFail, ref, more, ...links }: {
  docId: string; text: string; fileOf: (text: string) => File; disabled: boolean; onChange: () => void; onSaveKey: () => void
  onFail: (text: string, reason: string) => void; ref: Ref<Surface>; more: React.ReactNode
} & EditorLinks) {
  // Khoá trang nằm trong state để StrictMode không tạo hai bản sửa trên server.
  const [page, setPage] = useState(() => ({ key: randomId(), text }))
  // Chữ đang sửa gắn với trang của nó: đổi trang thì vị trí cũ hết nghĩa, còn trước đó thì chưa được mất.
  const edits = useRef({ key: page.key, map: new Map<string, string>() })
  const frame = useRef<Frame>(null)
  const gone = useRef(false)
  const q = useQuery({
    queryKey: ["edit-page", page.key], queryFn: () => createPreview(docId, fileOf(page.text), "edit"),
    staleTime: Infinity, gcTime: 0, retry: false,
  })
  const getContent = useCallback(() => (edits.current.key === page.key ? applyEdits(page.text, edits.current.map) : page.text), [page])
  const regions = useMemo(() => new Set(q.data?.regions ?? []), [q.data])

  const fail = useRef(onFail)
  useEffect(() => { fail.current = onFail })
  useEffect(() => {
    if (q.error) fail.current(getContent(), uploadErrorText(q.error))
    else if (q.data && regions.size === 0) fail.current(getContent(), "File này không có đoạn chữ nào sửa trực tiếp được.")
  }, [q.error, q.data, regions, getContent])

  // Dựng lại bản sửa từ chữ đang có (iframe tải lại sẽ về bản gốc, bản sửa trên server hết hạn).
  const reopen = () => {
    setPage({ key: randomId(), text: normalizeSource(getContent()) })
  }
  const onGone = () => {
    if (!gone.current) { gone.current = true; reopen() }
    else fail.current(getContent(), "Bản sửa đã hết hạn nên không mở lại được.")
  }

  useImperativeHandle(ref, () => ({
    getContent,
    rawAnchor: () => frame.current?.rawAnchor() ?? null,
    focusThread: (id) => frame.current?.focusThread(id),
    scrollToHeading: (id) => frame.current?.scrollToHeading(id),
    clearSelection: () => frame.current?.clearSelection(),
    bounds: () => frame.current?.bounds(),
  }), [getContent])

  const waiting = !q.data || regions.size === 0
  const { onLive } = links
  useEffect(() => { if (waiting) onLive(NOT_READY) }, [waiting, onLive])
  if (waiting) {
    return <div className="flex h-full items-center justify-center"><Spinner aria-hidden /><span className="sr-only">Đang mở trình sửa…</span></div>
  }
  return (
    <EditFrame key={page.key} ref={frame} previewId={q.data.id} regions={regions} disabled={disabled} more={more} {...links}
      onEdit={(id, html) => {
        if (edits.current.key !== page.key) edits.current = { key: page.key, map: new Map() }
        edits.current.map.set(id, html)
        onChange()
      }} onSaveKey={onSaveKey} onGone={onGone} onReload={reopen} />
  )
}
