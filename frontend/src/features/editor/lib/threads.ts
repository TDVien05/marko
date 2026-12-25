// Tô nền các đoạn đã comment ngay trong trình sửa Markdown. Chỉ là decoration của ProseMirror: không đụng vào nội dung file.
import { Extension } from "@tiptap/core"
import type { Node as PMNode } from "@tiptap/pm/model"
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import { DRAFT_ID, type Anchor } from "@/viewer/protocol"
import { place, squash } from "./anchors"

type Item = { id: string; anchor: Anchor }
type Range = { from: number; to: number }
type State = { set: DecorationSet; ranges: Map<string, Range> }
type Meta = { anchors: Item[]; activeId: string | null }

const key = new PluginKey<State>("marko-threads")
const EMPTY: State = { set: DecorationSet.empty, ranges: new Map() }

/** Chữ của tài liệu nối liền (không có dấu ngăn giữa các khối) kèm vị trí ProseMirror của từng ký tự. */
function textOf(doc: PMNode): { text: string; pos: number[] } {
  let text = ""
  const pos: number[] = []
  doc.descendants((n, p) => {
    if (!n.isText || !n.text) return
    for (let i = 0; i < n.text.length; i++) pos.push(p + i)
    text += n.text
  })
  return { text, pos }
}

function build(doc: PMNode, { anchors, activeId }: Meta): State {
  if (anchors.length === 0) return EMPTY
  const { text, pos } = textOf(doc)
  const sq = squash(text)
  const decos: Decoration[] = []
  const ranges = new Map<string, Range>()
  for (const { id, anchor } of anchors) {
    const found = place(text, anchor, sq)
    if (!found) continue
    const from = pos[found.start]
    const to = pos[found.end - 1] + 1
    ranges.set(id, { from, to })
    decos.push(Decoration.inline(from, to, { class: id === DRAFT_ID ? "marko-draft" : id === activeId ? "marko-active" : "marko-thread" }))
  }
  return { set: DecorationSet.create(doc, decos), ranges }
}

function mapState(prev: State, tr: Transaction): State {
  const ranges = new Map<string, Range>()
  for (const [id, r] of prev.ranges) {
    const from = tr.mapping.map(r.from, 1)
    const to = tr.mapping.map(r.to, -1)
    if (to > from) ranges.set(id, { from, to })
  }
  return { set: prev.set.map(tr.mapping, tr.doc), ranges }
}

/** Gõ chữ chỉ làm dịch vị trí; tìm lại đoạn chỉ chạy khi danh sách thread hoặc thread đang chọn đổi (`setThreads`). */
export const Threads = Extension.create<{ onClick: (id: string) => void }>({
  name: "threads",
  addOptions: () => ({ onClick: () => {} }),
  addProseMirrorPlugins() {
    const { onClick } = this.options
    return [new Plugin<State>({
      key,
      state: {
        init: () => EMPTY,
        apply(tr, prev, _old, next) {
          const meta = tr.getMeta(key) as Meta | undefined
          if (meta) return build(next.doc, meta)
          return tr.docChanged ? mapState(prev, tr) : prev
        },
      },
      props: {
        decorations: (state) => key.getState(state)?.set,
        handleClick(view, pos) {
          // Kéo bôi đen không phải bấm vào thread.
          const sel = view.dom.ownerDocument.getSelection()
          if (!view.state.selection.empty || (sel && !sel.isCollapsed)) return false
          let best: { id: string; size: number } | null = null
          for (const [id, r] of key.getState(view.state)?.ranges ?? []) {
            if (id === DRAFT_ID || pos < r.from || pos > r.to) continue
            if (!best || r.to - r.from < best.size) best = { id, size: r.to - r.from }
          }
          if (best) onClick(best.id)
          return false
        },
      },
    })]
  },
})

/** Dựng lại decoration. Đang gõ dở bằng bộ gõ (composition) thì không được đụng vào DOM: trả false, gọi lại sau `compositionend`. */
export function setThreads(view: EditorView, anchors: Item[], activeId: string | null): boolean {
  if (view.composing) return false
  view.dispatch(view.state.tr.setMeta(key, { anchors, activeId } satisfies Meta).setMeta("addToHistory", false))
  return true
}

/** Đoạn của thread trong tài liệu đang sửa, null nếu không tìm thấy. */
export const threadRange = (state: EditorState, id: string): Range | null => key.getState(state)?.ranges.get(id) ?? null
