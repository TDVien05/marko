import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useBlocker, useNavigate } from "react-router-dom"
import { ArrowLeft, Eye, FileCode, MessageSquare, MoreHorizontal, PencilLine, X } from "lucide-react"
import { toast } from "sonner"
import { SkipLink } from "@/components/SkipLink"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { useThreads } from "@/features/comments/api"
import { uploadVersion, useInvalidateDocs } from "@/features/documents/api"
import { MAX_BYTES, uploadErrorText, warningText } from "@/features/documents/upload"
import { ThreadPanel, type PanelTab } from "@/features/reader/components/ThreadPanel"
import { useMediaQuery } from "@/hooks/use-media-query"
import { ApiError } from "@/lib/api"
import type { Anchor, DocDetail, User, Version, Warning } from "@/lib/types"
import { createPreview } from "../api"
import { isLossless, openMarkdown } from "../lib/blocks"
import { clearEditDraft, saveEditDraft } from "../lib/draft"
import { normalizeSource } from "../lib/html"
import { HtmlEditor } from "./HtmlEditor"
import { PreviewFrame } from "./PreviewFrame"
import { VisualEditor, type Surface } from "./VisualEditor"

type Props = {
  doc: DocDetail
  me: User
  /** Version bắt đầu sửa. */
  base: Version
  content: string
  fromDraft: boolean
  /** Tải lại tài liệu, trả version mới nhất. */
  reloadLatest: () => Promise<Version>
  /** Bỏ nháp và mở lại từ version mới nhất. */
  onRestart: () => void
}

type Mode =
  | { kind: "visual"; opened: ReturnType<typeof openMarkdown> }
  | { kind: "html"; text: string }
  | { kind: "source"; text: string; forced: string | null } // forced: lý do không mở được trình sửa trực quan
type Dialog = { kind: "exit" } | { kind: "restart" } | { kind: "conflict"; latest: Version } | null

function open(text: string, isHtml: boolean): Mode {
  if (isHtml) return { kind: "html", text: normalizeSource(text) }
  const opened = openMarkdown(text)
  return isLossless(opened, text) ? { kind: "visual", opened } : { kind: "source", text, forced: "File này phải sửa bằng mã nguồn. Trình sửa trực quan chưa giữ nguyên được mọi ký tự của file." }
}

const clock = () => new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })

export function EditorView({ doc, me, base, content, fromDraft, reloadLatest, onRestart }: Props) {
  const isDesktop = useMediaQuery("(min-width: 1024px)")
  const navigate = useNavigate()
  const invalidate = useInvalidateDocs(doc.projectId)
  const readerUrl = `/p/${doc.projectId}/d/${doc.id}`

  const isHtml = doc.format === "html"
  const [mode, setMode] = useState<Mode>(() => open(content, isHtml))
  const visual = useRef<Surface>(null)
  const source = useRef<HTMLTextAreaElement>(null)
  const [dirty, setDirty] = useState(fromDraft)
  const [draftNote, setDraftNote] = useState<{ ok: boolean; text: string } | null>(fromDraft ? { ok: true, text: "Đang dùng bản nháp" } : null)
  const [busy, setBusy] = useState<"save" | "preview" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ id: string; warnings: Warning[] } | null>(null)
  const [dialog, setDialog] = useState<Dialog>(null)

  const getContent = useCallback(() => (mode.kind !== "source" ? visual.current?.getContent() : source.current?.value) ?? "", [mode])

  // ---- Bản nháp ----
  const timer = useRef<number | undefined>(undefined)
  const draftOk = useRef(true)
  const done = useRef(false) // đã lưu version hoặc đã bỏ nháp: không ghi nháp nữa
  const flush = useCallback((): boolean => {
    window.clearTimeout(timer.current)
    timer.current = undefined
    if (done.current) return false
    const text = getContent()
    if (!fromDraft && text === content) {
      clearEditDraft(me.id, doc.id)
      setDirty(false)
      setDraftNote(null)
      return false
    }
    const ok = saveEditDraft(me.id, doc.id, { content: text, baseVersionId: base.id })
    draftOk.current = ok
    setDraftNote(ok ? { ok, text: `Đã lưu nháp lúc ${clock()}` } : { ok, text: "Chưa lưu được nháp" })
    return true
  }, [getContent, fromDraft, content, me.id, doc.id, base.id])
  const onChange = useCallback(() => {
    setDirty(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, 1000)
  }, [flush])

  // Đóng hoặc ẩn trang trong lúc còn chờ 1 giây thì ghi ngay.
  const flushPending = useRef(() => {})
  useEffect(() => { flushPending.current = () => { if (timer.current !== undefined) flush() } })
  useEffect(() => {
    const now = () => flushPending.current()
    const onVisibility = () => { if (document.visibilityState === "hidden") now() }
    window.addEventListener("pagehide", now)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      window.removeEventListener("pagehide", now)
      document.removeEventListener("visibilitychange", onVisibility)
      window.clearTimeout(timer.current)
    }
  }, [])

  // Chỉ chặn khi rời đi là mất chữ, tức là không ghi được nháp.
  const wouldLose = dirty && draftNote?.ok === false
  useEffect(() => {
    if (!wouldLose) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [wouldLose])
  // Chuyển trang trong app (nút Back, hết phiên) cũng ghi nốt trước khi trình sửa bị gỡ.
  const blocker = useBlocker(() => { flushPending.current(); return dirty && !done.current && !draftOk.current })

  // ---- Lưu và xem trước ----
  const fileOf = (text: string) => new File([text], base.filename, { type: isHtml ? "text/html" : "text/markdown" })
  /** Kiểm tra như server để báo ngay. Trả null khi có lỗi. */
  const take = (): string | null => {
    setError(null)
    if (dirty) flush() // hết phiên giữa chừng thì chữ đã nằm trong nháp
    const text = getContent()
    const problem = text.trim() === "" ? "Tài liệu đang trống. Hãy viết ít nhất một dòng." : new Blob([text]).size > MAX_BYTES ? "Tài liệu lớn hơn 2 MB. Hãy bớt nội dung hoặc tách thành nhiều tài liệu." : null
    if (problem) setError(problem)
    return problem ? null : text
  }

  const save = async (against = base.id) => {
    if (busy) return
    const text = take()
    if (text === null) return
    if (text === content && !fromDraft) { toast.info("Nội dung chưa đổi nên không tạo version mới."); return }
    setBusy("save")
    try {
      const { version, warnings } = await uploadVersion(doc.id, fileOf(text), () => {}, against)
      done.current = true
      clearEditDraft(me.id, doc.id)
      invalidate()
      // Trang đọc chốt version theo dữ liệu có sẵn, nên phải có version mới trước khi chuyển sang.
      await reloadLatest().catch(() => {})
      if (version.id === against) toast.info("Nội dung chưa đổi nên không tạo version mới.")
      else toast.success(`Đã lưu version ${version.number}`)
      if (warnings.length) toast.warning(warnings.map(warningText).join(". "))
      navigate(readerUrl, { replace: true })
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== "VERSION_CONFLICT") { setError(uploadErrorText(e)); setBusy(null); return }
      try { setDialog({ kind: "conflict", latest: await reloadLatest() }) } catch (e2) { setError(uploadErrorText(e2)) }
      setBusy(null)
    }
  }

  const previewRetried = useRef(false)
  const showPreview = async (retry = false) => {
    if (busy) return
    previewRetried.current = retry
    const text = take()
    if (text === null) return
    setBusy("preview")
    try {
      setPreview(await createPreview(doc.id, fileOf(text)))
    } catch (e) {
      setPreview(null)
      setError(uploadErrorText(e))
    }
    setBusy(null)
  }
  const onPreviewGone = () => {
    if (!previewRetried.current) { void showPreview(true); return }
    setPreview(null)
    setError("Bản xem trước đã hết hạn. Hãy bấm Xem trước lần nữa.")
  }

  // ---- Thoát và đổi chế độ ----
  const exit = () => {
    if (dirty && flush()) setDialog({ kind: "exit" })
    else navigate(readerUrl)
  }
  const discard = () => {
    done.current = true
    window.clearTimeout(timer.current)
    clearEditDraft(me.id, doc.id)
  }
  const switchMode = () => {
    const text = getContent()
    setPreview(null)
    setMode(mode.kind !== "source" ? { kind: "source", text, forced: null } : open(text, isHtml))
  }

  const saveButton = useRef<HTMLButtonElement>(null)
  // Ctrl+S trong iframe không được lưu: bấm lần nữa (phím tắt của trang này) mới lưu.
  const onSaveKey = () => { saveButton.current?.focus(); toast.info("Bấm Enter để lưu version mới.") }

  const saveRef = useRef(save)
  useEffect(() => { saveRef.current = save })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "s") return
      e.preventDefault()
      if (!document.querySelector('[role="alertdialog"]')) void saveRef.current()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  // ---- Thread ----
  const threadsQ = useThreads(doc.id)
  const threads = threadsQ.data?.threads ?? null
  const openCount = threads?.filter((t) => !t.resolvedAt).length ?? 0
  const [tab, setTab] = useState<PanelTab>("open")
  const [activeId, setActiveId] = useState<string | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const pendingAnchor = useRef<Anchor | null>(null)
  const showAnchor = (a: Anchor) => { if (!visual.current?.showAnchor(a)) toast.info("Không tìm thấy đoạn này trong bản đang sửa.") }
  const selectThread = (id: string) => {
    setActiveId(id)
    const anchor = threads?.find((t) => t.id === id)?.anchor
    if (!anchor) return
    if (mode.kind === "source" || preview) { toast.info("Hãy về chế độ soạn thảo trực quan để tới đoạn này."); return }
    // Bottom sheet trả focus khi đóng xong, nên lúc đó mới chọn đoạn.
    if (sheetOpen) { pendingAnchor.current = anchor; setSheetOpen(false) }
    else showAnchor(anchor)
  }
  const panel = (
    <ThreadPanel threads={threads} positions={{}} tab={tab} onTab={setTab} activeId={activeId} onSelect={selectThread} projectId={doc.projectId} docId={doc.id}
      meId={me.id} isAdmin readOnly members={[]} viewedVersion={base.number} newDraft={null} onStartWholeDoc={() => {}} onNewChange={() => {}} onNewSubmit={() => {}}
      onNewCancel={() => {}} newSubmitting={false} newError={null} newNotice={null} />
  )

  const latestNumber = Math.max(threadsQ.data?.latestVersion ?? 0, doc.latestVersion)
  const more = useMemo(() => ({ label: mode.kind !== "source" ? "Sửa mã nguồn" : "Soạn thảo trực quan", Icon: mode.kind !== "source" ? FileCode : PencilLine }), [mode.kind])
  const moreMenu = (
    <div className="flex shrink-0 items-center gap-1">
      {!isDesktop && openCount > 0 && (
        <Button type="button" variant="ghost" className="px-2" aria-label={`Thread đang mở: ${openCount}`} onClick={() => setSheetOpen(true)}><MessageSquare aria-hidden /> {openCount}</Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" aria-label="Thêm tuỳ chọn" disabled={!!busy}><MoreHorizontal aria-hidden /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={switchMode}><more.Icon aria-hidden /> {more.label}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )

  const sourceLabel = isHtml ? "Mã nguồn HTML" : "Mã nguồn Markdown"
  const leaving = blocker.state === "blocked"
  return (
    <div className="flex h-dvh flex-col">
      <title>{`Sửa ${doc.title} | Marko`}</title>
      <SkipLink><a href="#doc-editor">Tới nội dung đang sửa</a></SkipLink>
      <header className="flex min-h-14 shrink-0 items-center gap-2 border-b bg-background px-2 sm:px-4">
        <Button type="button" variant="ghost" size="icon" className="size-11 shrink-0 text-muted-foreground sm:size-9" aria-label="Thoát trình sửa" onClick={exit}><ArrowLeft aria-hidden /></Button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-semibold sm:text-base">{doc.title}</h1>
          <p role="status" className={draftNote?.ok === false ? "truncate text-xs text-destructive" : "truncate text-xs text-muted-foreground"}>
            {draftNote?.text ?? `Sửa từ version ${base.number}`}
          </p>
        </div>
        <Button type="button" variant="outline" className="shrink-0 max-sm:size-11 max-sm:p-0" aria-label={preview ? "Quay lại sửa" : "Xem trước"} disabled={!!busy} onClick={() => (preview ? setPreview(null) : void showPreview())}>
          {busy === "preview" ? <Spinner aria-hidden /> : preview ? <PencilLine aria-hidden /> : <Eye aria-hidden />}
          <span className="max-sm:hidden">{preview ? "Quay lại sửa" : "Xem trước"}</span>
        </Button>
        <Button type="button" variant="outline" className="shrink-0 max-sm:hidden" disabled={busy === "save"} onClick={exit}>Huỷ</Button>
        <Button ref={saveButton} type="button" className="shrink-0 max-sm:h-11" disabled={!!busy} onClick={() => void save()}>{busy === "save" && <Spinner aria-hidden />} Lưu</Button>
      </header>

      <div className="shrink-0 empty:hidden">
        {error && <Bar role="alert" variant="destructive" title={error} action={<Button type="button" size="icon-sm" variant="ghost" aria-label="Đóng thông báo lỗi" onClick={() => setError(null)}><X aria-hidden /></Button>}>Nội dung bạn viết vẫn còn nguyên.</Bar>}
        {fromDraft && (
          <Bar role="status" title="Đang mở bản nháp bạn viết dở." action={<Button type="button" size="sm" variant="outline" disabled={!!busy} onClick={() => setDialog({ kind: "restart" })}>Bỏ nháp, lấy bản mới nhất</Button>} />
        )}
        {latestNumber > base.number && (
          <Bar role="status" title={`Đã có version ${latestNumber}. Bạn đang sửa từ version ${base.number}.`}
            action={<Button asChild size="sm" variant="outline"><a href={`${readerUrl}?v=${latestNumber}`} target="_blank" rel="noopener">Xem version {latestNumber}</a></Button>} />
        )}
        {mode.kind === "source" && mode.forced && <Bar role="status" title={mode.forced} />}
        {mode.kind === "html" && !preview && /<script\b/i.test(mode.text) && (
          <Bar role="status" title="Biểu đồ, tab và phần chỉ hiện khi JavaScript chạy sẽ trống hoặc bị ẩn ở đây."
            action={<Button type="button" size="sm" variant="outline" disabled={!!busy} onClick={switchMode}>Sửa mã nguồn</Button>} />
        )}
        {preview && <Bar role="status" title="Đây là bản xem trước, chưa lưu.">{preview.warnings.map(warningText).join(". ")}</Bar>}
      </div>

      <div className="flex min-h-0 flex-1">
        <main className="flex min-w-0 flex-1 flex-col">
          {preview && <PreviewFrame key={preview.id} id={preview.id} onGone={onPreviewGone} />}
          <div hidden={!!preview} className="min-h-0 flex-1">
            {mode.kind === "visual" ? <VisualEditor ref={visual} opened={mode.opened} disabled={busy === "save"} onChange={onChange} more={moreMenu} />
              : mode.kind === "html" ? (
                <HtmlEditor ref={visual} docId={doc.id} text={mode.text} fileOf={fileOf} disabled={busy === "save"} onChange={onChange} onSaveKey={onSaveKey} more={moreMenu}
                  onFail={(text, reason) => setMode({ kind: "source", text, forced: reason })} />
              ) : (
                <div className="flex h-full flex-col">
                  <div className="flex shrink-0 items-center justify-between border-b px-4 py-1"><span className="text-sm text-muted-foreground">{sourceLabel}</span>{moreMenu}</div>
                  <Textarea ref={source} id="doc-editor" aria-label={sourceLabel} defaultValue={mode.text} readOnly={busy === "save"} onChange={onChange} spellCheck={false}
                    className="field-sizing-fixed min-h-0 flex-1 resize-none rounded-none border-0 bg-white p-4 font-mono text-base leading-relaxed shadow-none sm:text-sm" />
                </div>
              )}
          </div>
        </main>
        {isDesktop && openCount > 0 && <aside aria-label="Thread" className="w-88 shrink-0 border-l">{panel}</aside>}
      </div>

      {!isDesktop && (
        <Drawer open={sheetOpen} onOpenChange={setSheetOpen} autoFocus>
          <DrawerContent className="h-[80dvh] gap-0" onCloseAutoFocus={(e) => {
            const anchor = pendingAnchor.current
            if (!anchor) return
            pendingAnchor.current = null
            e.preventDefault()
            showAnchor(anchor)
          }}>
            <DrawerHeader className="relative border-b py-3 pr-14 group-data-[vaul-drawer-direction=bottom]/drawer-content:text-left">
              <DrawerTitle>Thread ({openCount} đang mở)</DrawerTitle>
              <DrawerDescription className="sr-only">Danh sách thread của tài liệu</DrawerDescription>
              <DrawerClose asChild><Button variant="ghost" size="icon" className="absolute top-1 right-2 size-11" aria-label="Đóng"><X aria-hidden /></Button></DrawerClose>
            </DrawerHeader>
            <div className="min-h-0 flex-1">{panel}</div>
          </DrawerContent>
        </Drawer>
      )}

      <AlertDialog open={leaving || dialog?.kind === "exit"} onOpenChange={(o) => { if (!o) { setDialog(null); if (leaving) blocker.reset() } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Thoát khi chưa lưu?</AlertDialogTitle>
            <AlertDialogDescription>
              {draftNote?.ok === false
                ? "Trình duyệt không lưu được bản nháp, nên thoát bây giờ là mất phần bạn vừa sửa."
                : "Bản nháp nằm trên trình duyệt này. Lần sau bấm Sửa, bạn sẽ viết tiếp từ đó."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Tiếp tục sửa</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { discard(); if (leaving) blocker.proceed(); else navigate(readerUrl) }}>Bỏ bản nháp</AlertDialogAction>
            {draftNote?.ok !== false && <AlertDialogAction onClick={() => navigate(readerUrl)}>Giữ nháp và thoát</AlertDialogAction>}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={dialog?.kind === "restart"} onOpenChange={(o) => { if (!o) setDialog(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Bỏ bản nháp?</AlertDialogTitle>
            <AlertDialogDescription>Phần bạn viết trong bản nháp sẽ mất. Trình sửa mở lại từ version mới nhất.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Giữ bản nháp</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { discard(); onRestart() }}>Bỏ bản nháp</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={dialog?.kind === "conflict"} onOpenChange={(o) => { if (!o) setDialog(null) }}>
        {dialog?.kind === "conflict" && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{dialog.latest.uploadedBy?.name ?? "Người khác"} vừa lưu version {dialog.latest.number}</AlertDialogTitle>
              <AlertDialogDescription>
                Bạn đang sửa từ version {base.number}. Nếu vẫn lưu bản của bạn, thay đổi ở version {dialog.latest.number} sẽ <strong>không</strong> có trong version mới, nhưng vẫn xem lại được ở version {dialog.latest.number}.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Tiếp tục sửa</AlertDialogCancel>
              <Button asChild variant="outline"><a href={`${readerUrl}?v=${dialog.latest.number}`} target="_blank" rel="noopener">Xem version {dialog.latest.number}</a></Button>
              <AlertDialogAction onClick={() => { void save(dialog.latest.id) }}>Vẫn lưu bản của tôi</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </div>
  )
}

function Bar({ title, children, action, ...props }: { title: string; action?: React.ReactNode } & React.ComponentProps<typeof Alert>) {
  return (
    <Alert className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-none border-x-0 border-t-0 py-2" {...props}>
      <div className="min-w-0 flex-1 basis-60">
        <AlertTitle className="line-clamp-none">{title}</AlertTitle>
        {children && <AlertDescription>{children}</AlertDescription>}
      </div>
      {action && <div className="ml-auto shrink-0">{action}</div>}
    </Alert>
  )
}
