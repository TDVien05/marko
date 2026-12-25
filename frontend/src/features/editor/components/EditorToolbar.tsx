import { useEffect, useRef, useState, type FormEvent } from "react"
import { useEditorState, type Editor } from "@tiptap/react"
import { Bold, ChevronDown, Code, Italic, Link2, List, ListChecks, ListOrdered, Minus, Redo2, SquareCode, Strikethrough, Table, TextQuote, Undo2 } from "lucide-react"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Separator } from "@/components/ui/separator"
import { cn } from "@/lib/utils"
import { completeUrl, isSafeUrl } from "../lib/url"

const LEVELS = [1, 2, 3, 4] as const
const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent)
/** Khung thanh công cụ dùng chung cho trình sửa Markdown và HTML. */
export const toolbarClass = "flex shrink-0 items-center border-b bg-background px-2"
export const toolbarRowClass = "flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto p-1 [scrollbar-width:none] [&_button]:h-8 [&_button[data-size=icon]]:w-8 pointer-coarse:[&_button]:min-h-11 pointer-coarse:[&_button]:min-w-11"
export const Divider = () => <Separator orientation="vertical" className="mx-1 data-[orientation=vertical]:h-5" />

export const keys = (k: string) => (isMac ? `⌘${k}` : `Ctrl+${k}`)

export function ToolButton({ label, hint, icon, active, onClick, off }: {
  label: string; hint: string; icon: React.ReactNode; active: boolean; onClick: () => void; off: boolean
}) {
  return (
    <Hint text={hint ? `${label} (${hint})` : label}>
      <Button type="button" variant="ghost" size="icon" aria-label={label} aria-pressed={active} disabled={off} className={cn(active && "bg-accent")}
        onMouseDown={(e) => e.preventDefault()} onClick={onClick}>{icon}</Button>
    </Hint>
  )
}

export function EditorToolbar({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      heading: e.isActive("heading") ? Number(e.getAttributes("heading").level) : 0,
      code: e.isActive("codeBlock"), quote: e.isActive("blockquote"), table: e.isActive("table"),
      bold: e.isActive("bold"), italic: e.isActive("italic"), strike: e.isActive("strike"), inlineCode: e.isActive("code"), link: e.isActive("link"),
      bullet: e.isActive("bulletList"), ordered: e.isActive("orderedList"), task: e.isActive("taskList"),
      undo: e.can().undo(), redo: e.can().redo(),
    }),
  })
  const run = () => editor.chain().focus()
  const style = s.code ? "Khối code" : s.heading ? `Tiêu đề ${s.heading}` : "Đoạn văn"
  // Trong khối code không có chữ đậm hay link; trong ô bảng Markdown chỉ có chữ và định dạng trong câu.
  const noMarks = disabled || s.code
  const noBlocks = disabled || s.table

  const toggle = (label: string, hint: string, icon: React.ReactNode, active: boolean, onClick: () => void, off = noMarks) => (
    <ToolButton label={label} hint={hint} icon={icon} active={active} onClick={onClick} off={off} />
  )

  const [linkOpen, setLinkOpen] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "k" || !editor.isFocused) return
      e.preventDefault()
      if (!noMarks) setLinkOpen(true)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  return (
    <div role="group" aria-label="Định dạng" className={toolbarClass}>
      {/* Màn hẹp thì thanh cuộn ngang; mép phải mờ dần để thấy là còn nút. */}
      <div className={cn(toolbarRowClass, "max-md:pr-8 max-md:mask-r-from-[calc(100%-1.5rem)]")}>
        {toggle("Hoàn tác", keys("Z"), <Undo2 aria-hidden />, false, () => run().undo().run(), disabled || !s.undo)}
        {toggle("Làm lại", keys("Shift+Z"), <Redo2 aria-hidden />, false, () => run().redo().run(), disabled || !s.redo)}
        <Divider />
        <Menu label="Kiểu đoạn" text={style} disabled={noBlocks} editor={editor}>
          <DropdownMenuItem onSelect={() => run().setParagraph().run()}>Đoạn văn</DropdownMenuItem>
          {LEVELS.map((level) => <DropdownMenuItem key={level} onSelect={() => run().setHeading({ level }).run()}>Tiêu đề {level}</DropdownMenuItem>)}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => run().toggleBlockquote().run()}><TextQuote aria-hidden /> {s.quote ? "Bỏ trích dẫn" : "Trích dẫn"}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => run().toggleCodeBlock().run()}><SquareCode aria-hidden /> {s.code ? "Bỏ khối code" : "Khối code"}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => run().setHorizontalRule().run()}><Minus aria-hidden /> Đường kẻ</DropdownMenuItem>
        </Menu>
        <Divider />
        {toggle("Đậm", keys("B"), <Bold aria-hidden />, s.bold, () => run().toggleBold().run())}
        {toggle("Nghiêng", keys("I"), <Italic aria-hidden />, s.italic, () => run().toggleItalic().run())}
        {toggle("Gạch ngang", "", <Strikethrough aria-hidden />, s.strike, () => run().toggleStrike().run())}
        {toggle("Code trong câu", keys("E"), <Code aria-hidden />, s.inlineCode, () => run().toggleCode().run())}
        <LinkButton active={s.link} disabled={noMarks} open={linkOpen} onOpenChange={setLinkOpen} getHref={() => String(editor.getAttributes("link").href ?? "")} refocus={() => editor.commands.focus()}
          onSet={(href, typed) => {
            const chain = editor.chain().focus()
            if (editor.state.selection.empty && !s.link) chain.insertContent({ type: "text", text: typed, marks: [{ type: "link", attrs: { href } }] }).run()
            else chain.extendMarkRange("link").setLink({ href }).run()
          }}
          onUnset={() => editor.chain().focus().extendMarkRange("link").unsetLink().run()} />
        <Divider />
        <Menu label="Danh sách" icon={s.task ? <ListChecks aria-hidden /> : s.ordered ? <ListOrdered aria-hidden /> : <List aria-hidden />} active={s.bullet || s.ordered || s.task} disabled={noBlocks} editor={editor}>
          <DropdownMenuItem onSelect={() => run().toggleBulletList().run()}><List aria-hidden /> Gạch đầu dòng</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => run().toggleOrderedList().run()}><ListOrdered aria-hidden /> Đánh số</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => run().toggleTaskList().run()}><ListChecks aria-hidden /> Việc cần làm</DropdownMenuItem>
          {(s.bullet || s.ordered || s.task) && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => { if (!run().sinkListItem("listItem").run()) run().sinkListItem("taskItem").run() }}>Lùi vào một cấp</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => { if (!run().liftListItem("listItem").run()) run().liftListItem("taskItem").run() }}>Đưa ra một cấp</DropdownMenuItem>
            </>
          )}
        </Menu>
        <Menu label="Bảng" icon={<Table aria-hidden />} active={s.table} disabled={noMarks} editor={editor}>
          {s.table ? (
            <>
              <DropdownMenuItem onSelect={() => run().addRowBefore().run()}>Thêm hàng phía trên</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => run().addRowAfter().run()}>Thêm hàng phía dưới</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => run().addColumnBefore().run()}>Thêm cột bên trái</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => run().addColumnAfter().run()}>Thêm cột bên phải</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => run().deleteRow().run()}>Xoá hàng</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => run().deleteColumn().run()}>Xoá cột</DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => run().deleteTable().run()}>Xoá bảng</DropdownMenuItem>
            </>
          ) : <DropdownMenuItem onSelect={() => run().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>Chèn bảng 3 × 3</DropdownMenuItem>}
        </Menu>
      </div>
    </div>
  )
}

function Menu({ label, text, icon, active, disabled, editor, children }: {
  label: string; text?: string; icon?: React.ReactNode; active?: boolean; disabled: boolean; editor: Editor; children: React.ReactNode
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" disabled={disabled} aria-label={text ? `${label}: ${text}` : label} className={cn("gap-1 px-2 font-normal", active && "bg-accent")}>
          {icon ?? <span className="min-w-20 text-left">{text}</span>}<ChevronDown aria-hidden className="size-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      {/* Đóng menu thì trả con trỏ về chỗ đang sửa, không về nút. */}
      <DropdownMenuContent align="start" className="min-w-52" onCloseAutoFocus={(e) => { e.preventDefault(); editor.commands.focus() }}>{children}</DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Hộp nhập link dùng chung cho trình sửa Markdown và HTML. onSet nhận địa chỉ (và chữ người dùng gõ) đã qua completeUrl và isSafeUrl. */
export function LinkButton({ active, disabled, open, onOpenChange, getHref, onSet, onUnset, refocus }: {
  active: boolean; disabled: boolean; open: boolean; onOpenChange: (open: boolean) => void
  getHref: () => string; onSet: (href: string, typed: string) => void; onUnset: () => void; refocus: () => void
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange} modal>
      <Hint text={`Link (${keys("K")})`}>
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost" size="icon" aria-label="Link" aria-pressed={active} disabled={disabled} className={cn(active && "bg-accent")}><Link2 aria-hidden /></Button>
        </PopoverTrigger>
      </Hint>
      <PopoverContent align="start" className="w-[min(92vw,22rem)]" onCloseAutoFocus={(e) => { e.preventDefault(); refocus() }}>
        <LinkForm active={active} initial={getHref()} onSet={(href, typed) => { onSet(href, typed); onOpenChange(false) }} onUnset={() => { onUnset(); onOpenChange(false) }} />
      </PopoverContent>
    </Popover>
  )
}

// Mỗi lần mở hộp là một lần dựng form, nên ô nhập luôn bắt đầu từ link hiện có.
function LinkForm({ active, initial, onSet, onUnset }: { active: boolean; initial: string; onSet: (href: string, typed: string) => void; onUnset: () => void }) {
  const [url, setUrl] = useState(initial)
  const [error, setError] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const href = completeUrl(url)
    if (!isSafeUrl(href)) { setError(true); input.current?.focus(); return }
    onSet(href, url.trim())
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <Field data-invalid={error || undefined}>
        <FieldLabel htmlFor="link-url">Địa chỉ link</FieldLabel>
        <Input id="link-url" ref={input} value={url} inputMode="url" autoComplete="off" placeholder="https://…" aria-invalid={error || undefined} aria-describedby={error ? "link-error" : undefined}
          onChange={(e) => { setUrl(e.target.value); setError(false) }} />
        {error && <FieldError id="link-error">Nhập địa chỉ web, email, #mục hoặc đường dẫn tương đối.</FieldError>}
      </Field>
      <div className="flex justify-end gap-2">
        {active && <Button type="button" variant="outline" onClick={onUnset}>Bỏ link</Button>}
        <Button type="submit">{active ? "Đổi link" : "Thêm link"}</Button>
      </div>
    </form>
  )
}
