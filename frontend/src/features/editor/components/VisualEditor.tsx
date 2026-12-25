import { useImperativeHandle, useState, type Ref } from "react"
import { EditorContent, useEditor, type Editor } from "@tiptap/react"
import { TextSelection } from "@tiptap/pm/state"
import { toast } from "sonner"
import type { Anchor } from "@/lib/types"
import { resolveAnchor } from "@/viewer/anchor"
import { saveMarkdown, type OpenedDoc } from "../lib/blocks"
import { extensions } from "../lib/extensions"
import { cleanPastedHtml } from "../lib/paste"
import { EditorToolbar } from "./EditorToolbar"
import "../editor.css"

export type Surface = { getContent: () => string; showAnchor: (a: Anchor) => boolean }

/** Tìm đoạn được comment trong bản đang sửa, bỏ mọi khoảng trắng vì trang đọc và trình sửa khác nhau ở đó. */
function selectAnchor(editor: Editor, anchor: Anchor): boolean {
  let text = ""
  const at: number[] = []
  editor.state.doc.descendants((n, pos) => {
    for (let i = 0; i < (n.text?.length ?? 0); i++) if (!/\s/.test(n.text![i])) { text += n.text![i]; at.push(pos + i) }
  })
  const strip = (s: string) => s.replace(/\s+/g, "")
  const exact = strip(anchor.exact)
  const found = resolveAnchor(text, { exact, prefix: strip(anchor.prefix), suffix: strip(anchor.suffix), start: anchor.start, end: anchor.start + exact.length })
  if (!found || found.end <= found.start) return false
  const { state, view } = editor
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, at[found.start], at[found.end - 1] + 1)).scrollIntoView())
  view.focus()
  return true
}

export function VisualEditor({ opened, disabled, onChange, ref, more }: {
  opened: OpenedDoc; disabled: boolean; onChange: () => void; ref: Ref<Surface>; more: React.ReactNode
}) {
  const editor = useEditor({
    extensions,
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

  useImperativeHandle(ref, () => ({
    getContent: () => saveMarkdown(opened, original, editor.state.doc),
    showAnchor: (a) => selectAnchor(editor, a),
  }), [editor, opened, original])

  return (
    <div className="flex h-full min-h-0 flex-col">
      <EditorToolbar editor={editor} disabled={disabled} more={more} />
      <div className="min-h-0 flex-1 overflow-y-auto bg-white" onClick={(e) => { if (e.target === e.currentTarget) editor.commands.focus("end") }}>
        <EditorContent editor={editor} />
      </div>
    </div>
  )
}
