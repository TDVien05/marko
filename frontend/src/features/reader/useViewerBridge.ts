import { useCallback, useEffect, useRef, useState } from "react"
import { DRAFT_ID, type Anchor, type EditViewerMessage, type HeadingInfo, type ParentMessage, type Rect } from "@/viewer/protocol"
import { parseViewerMessage } from "./lib/messages"
import type { Positions } from "./lib/order"

export type AnchorItem = { id: string; anchor: Anchor }
export type Selection = { anchor: Anchor; rect: Rect }

type Options = {
  anchors: AnchorItem[]
  activeId: string | null
  onThreadClick: (id: string) => void
  onThreadHidden: (id: string) => void
  onShortcut: () => void
  /** Chỉ trình sửa truyền vào; trang đọc không, nên message sửa giả mạo ở đó vô tác dụng. */
  onEdit?: (m: EditViewerMessage) => void
}

/**
 * Cầu nối với iframe. Chỉ nhận message có event.source là contentWindow của iframe này
 * (không dùng event.origin vì iframe sandbox có origin "null"), sau khi kiểm tra schema.
 * Không message nào được tự gửi dữ liệu lên server.
 */
export function useViewerBridge(opts: Options) {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState(false)
  const [headings, setHeadings] = useState<HeadingInfo[]>([])
  const [activeHeading, setActiveHeading] = useState<string | null>(null)
  const [positions, setPositions] = useState<Positions>({})
  const [selection, setSelection] = useState<Selection | null>(null)

  const latest = useRef(opts)
  const sent = useRef<{ ids: Set<string>; headingIds: Set<string> }>({ ids: new Set(), headingIds: new Set() })
  useEffect(() => { latest.current = opts })

  const post = useCallback((msg: ParentMessage) => {
    // Iframe có origin rỗng nên targetOrigin phải là "*"; chỉ gửi vào đúng contentWindow này.
    iframeRef.current?.contentWindow?.postMessage(msg, "*")
  }, [])

  const sendAnchors = useCallback(() => {
    const { anchors, activeId } = latest.current
    sent.current.ids = new Set(anchors.map((a) => a.id))
    post({ type: "marko:set-anchors", anchors, activeId })
  }, [post])

  useEffect(() => {
    function onMessage(e: MessageEvent) {
      const win = iframeRef.current?.contentWindow
      if (!win || e.source !== win) return
      const m = parseViewerMessage(e.data)
      if (!m) return
      switch (m.type) {
        case "marko:ready":
          sent.current.headingIds = new Set(m.headings.map((h) => h.id))
          setHeadings(m.headings)
          setReady(true)
          sendAnchors()
          break
        case "marko:selection":
          setSelection((cur) => (JSON.stringify(cur) === JSON.stringify(m.selection) ? cur : m.selection))
          break
        case "marko:anchors-resolved": {
          const next: Positions = {}
          for (const r of m.results) if (sent.current.ids.has(r.id)) next[r.id] = r.start
          setPositions(next)
          break
        }
        case "marko:thread-click":
          if (m.id !== DRAFT_ID && sent.current.ids.has(m.id)) latest.current.onThreadClick(m.id)
          break
        case "marko:thread-hidden":
          if (sent.current.ids.has(m.id)) latest.current.onThreadHidden(m.id)
          break
        case "marko:active-heading":
          setActiveHeading(m.id === null || sent.current.headingIds.has(m.id) ? m.id : null)
          break
        case "marko:comment-shortcut":
          latest.current.onShortcut()
          break
        case "marko:edit":
        case "marko:edit-state":
        case "marko:edit-shortcut":
          latest.current.onEdit?.(m)
          break
      }
    }
    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
  }, [sendAnchors])

  const anchorsKey = JSON.stringify(opts.anchors) + "|" + opts.activeId
  useEffect(() => { if (ready) sendAnchors() }, [ready, anchorsKey, sendAnchors])

  const focusThread = useCallback((id: string) => post({ type: "marko:focus-thread", id }), [post])
  const scrollToHeading = useCallback((id: string) => post({ type: "marko:scroll-to-heading", id }), [post])

  return { iframeRef, post, ready, headings, activeHeading, positions, selection, setSelection, focusThread, scrollToHeading }
}
