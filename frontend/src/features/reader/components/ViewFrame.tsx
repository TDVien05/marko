import { useEffect, useMemo, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { ApiError, errorMessage, get } from "@/lib/api"
import { useViewerBridge } from "../useViewerBridge"
import type { DocSurface, SurfaceProps } from "../surface"

/** Bản xem: iframe sandbox của version đã lưu. Không thêm quyền cho iframe. */
export function ViewFrame({ versionId, title, onReload, anchors, activeId, onThreadClick, onThreadHidden, onShortcut, onSurface }: SurfaceProps & {
  versionId: string; title: string; onReload: () => void
}) {
  const bridge = useViewerBridge({ anchors, activeId, onThreadClick, onThreadHidden, onShortcut })
  const { iframeRef, ready, headings, activeHeading, positions, selection, setSelection, focusThread, scrollToHeading } = bridge
  const [frameError, setFrameError] = useState<string | null>(null)
  const [frameKey, setFrameKey] = useState(0)
  const readyRef = useRef(ready)
  const reloaded = useRef(false)
  useEffect(() => { readyRef.current = ready }, [ready])

  const surface = useMemo<DocSurface>(() => ({
    ready, headings, activeHeading, positions, selection: selection?.rect ?? null,
    getAnchor: () => (selection ? { anchor: selection.anchor, versionId } : null),
    clearSelection: () => setSelection(null), focusThread, scrollToHeading,
    bounds: () => iframeRef.current?.getBoundingClientRect(),
  }), [ready, headings, activeHeading, positions, selection, versionId, setSelection, focusThread, scrollToHeading, iframeRef])
  useEffect(() => { onSurface(surface) }, [surface, onSurface])

  useEffect(() => {
    if (ready) { setFrameError(null); return }
    const t = window.setTimeout(() => setFrameError((e) => e ?? "Tài liệu tải lâu hơn dự kiến hoặc không hiển thị được."), 12_000)
    return () => window.clearTimeout(t)
  }, [ready, frameKey])

  // Iframe không đọc được body lỗi, nên hỏi lại URL để lấy message của server.
  const checkFrame = () => {
    window.setTimeout(() => {
      if (readyRef.current) return
      get(`/api/versions/${versionId}/render`).catch((e) => {
        if (!(e instanceof ApiError) || readyRef.current) return // body là HTML thì cứ chờ tiếp
        // Người xem chỉ mở được bản mới nhất: version cũ trả 404 (hoặc 401 với khách) khi có version mới đúng lúc họ mở trang.
        if ((e.status === 404 || e.status === 401) && !reloaded.current) { reloaded.current = true; onReload(); return }
        setFrameError(errorMessage(e))
      })
    }, 1000)
  }

  return (
    <div className="relative min-h-0 flex-1">
      <iframe
        id="doc-frame"
        key={frameKey}
        onLoad={checkFrame}
        ref={iframeRef}
        title={`Nội dung tài liệu: ${title}`}
        src={`/api/versions/${versionId}/render`}
        sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
        className="absolute inset-0 size-full border-0 bg-white"
      />
      {!ready && (
        <div className="absolute inset-0 bg-background p-6" role={frameError ? "alert" : "status"}>
          {frameError ? (
            <Empty className="h-full">
              <EmptyHeader><EmptyDescription>{frameError}</EmptyDescription></EmptyHeader>
              <EmptyContent><Button variant="outline" onClick={() => { setFrameError(null); setFrameKey((k) => k + 1) }}>Tải lại tài liệu</Button></EmptyContent>
            </Empty>
          ) : (
            <div className="space-y-3"><span className="sr-only">Đang tải tài liệu…</span><Skeleton className="h-8 w-1/2" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-5/6" /><Skeleton className="h-4 w-full" /></div>
          )}
        </div>
      )}
    </div>
  )
}
