import type { Anchor, HeadingInfo, Rect } from "@/viewer/protocol"
import type { Positions } from "./lib/order"
import type { AnchorItem } from "./useViewerBridge"

/** Những gì ReaderView cần biết về phần giữa trang, dù đó là bản xem (iframe) hay trình sửa. */
export type DocSurface = {
  ready: boolean
  headings: HeadingInfo[]
  activeHeading: string | null
  positions: Positions
  selection: Rect | null // tương đối với bounds()
  getAnchor: () => { anchor: Anchor; versionId: string } | { error: string } | null
  clearSelection: () => void
  focusThread: (id: string) => void
  scrollToHeading: (id: string) => void
  bounds: () => DOMRect | undefined
}

export type SurfaceProps = {
  anchors: AnchorItem[]
  activeId: string | null
  onThreadClick: (id: string) => void
  onThreadHidden: (id: string) => void
  onShortcut: () => void
  onSurface: (s: DocSurface) => void // object memo hoá, gọi trong effect
}
