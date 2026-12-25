import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader } from "@/components/ui/empty"
import { Spinner } from "@/components/ui/spinner"
import { useViewerBridge } from "@/features/reader/useViewerBridge"
import { ApiError, errorMessage, get } from "@/lib/api"

const nothing = () => {}

/** Bản render của server, cùng sandbox với trang đọc. onGone: bản xem trước hết hạn hoặc đã bị thay. */
export function PreviewFrame({ id, onGone }: { id: string; onGone: () => void }) {
  const bridge = useViewerBridge({ anchors: [], activeId: null, onThreadClick: nothing, onThreadHidden: nothing, onShortcut: nothing })
  const [error, setError] = useState<string | null>(null)
  const ready = useRef(false)
  useEffect(() => { ready.current = bridge.ready }, [bridge.ready])

  // Iframe không cho biết mã lỗi, nên không thấy viewer báo sẵn sàng thì hỏi lại URL.
  const check = () => {
    window.setTimeout(() => {
      if (ready.current) return
      get(`/api/previews/${id}/render`).catch((e) => {
        if (ready.current || !(e instanceof ApiError)) return // body là HTML: bản xem trước vẫn còn, chờ tiếp
        if (e.status === 404) onGone()
        else setError(errorMessage(e))
      })
    }, 700)
  }

  return (
    <div className="relative min-h-0 flex-1">
      <iframe ref={bridge.iframeRef} onLoad={check} title="Bản xem trước" src={`/api/previews/${id}/render`}
        sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" className="absolute inset-0 size-full border-0 bg-white" />
      {!bridge.ready && (
        <div className="absolute inset-0 flex items-center justify-center bg-background" role={error ? "alert" : "status"}>
          {error ? (
            <Empty>
              <EmptyHeader><EmptyDescription>{error}</EmptyDescription></EmptyHeader>
              <EmptyContent><Button variant="outline" onClick={onGone}>Thử lại</Button></EmptyContent>
            </Empty>
          ) : <><Spinner aria-hidden /><span className="sr-only">Đang tải bản xem trước…</span></>}
        </div>
      )}
    </div>
  )
}
