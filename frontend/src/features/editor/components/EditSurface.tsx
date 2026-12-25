import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from "react"
import { createPortal, flushSync } from "react-dom"
import { useBlocker } from "react-router-dom"
import { Eye, FileCode, MoreHorizontal, PencilLine, Trash2, X } from "lucide-react"
import { toast } from "sonner"
import { LoadingState, QueryError } from "@/components/states"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { uploadVersion, useInvalidateDocs } from "@/features/documents/api"
import { MAX_BYTES, uploadErrorText, warningText } from "@/features/documents/upload"
import type { Positions } from "@/features/reader/lib/order"
import type { DocSurface, SurfaceProps } from "@/features/reader/surface"
import { ApiError } from "@/lib/api"
import type { DocDetail, User, Version, Warning } from "@/lib/types"
import { resolveAnchor } from "@/viewer/anchor"
import { createPreview, useVersionRender, useVersionText } from "../api"
import { isLossless, openMarkdown } from "../lib/blocks"
import { clearEditDraft, loadEditDraft, saveEditDraft } from "../lib/draft"
import { rebase } from "../lib/anchors"
import { normalizeSource } from "../lib/html"
import { HtmlEditor } from "./HtmlEditor"
import { PreviewFrame } from "./PreviewFrame"
import { NOT_READY, VisualEditor, type Live, type Surface } from "./VisualEditor"

export type EditProps = SurfaceProps & {
  doc: DocDetail
  me: User
  /** Version đang xem (mới nhất). Chỉ dùng lúc mở: sau đó trình sửa tự theo dõi version đã lưu. */
  version: Version
  latestNumber: number
  /** Đang ở chế độ Chỉnh sửa. Khi xem, trình sửa vẫn mounted (ẩn) để giữ con trỏ và undo. */
  active: boolean
  /** Mở tự động (chưa ai chọn "Chỉnh sửa"): không dùng được thì báo `onUnavailable` thay vì ép người dùng vào mã nguồn. */
  auto: boolean
  lostRole: boolean
  /** Ô ở header của trang đọc, nơi vẽ nút Lưu. */
  slot: HTMLElement | null
  /** Ghi bản nháp ngay. ReaderView gọi trước khi remount, vì remount không đi qua blocker. */
  flushRef: MutableRefObject<(() => boolean) | null>
  refetchDoc: () => Promise<DocDetail>
  onDirty: (dirty: boolean) => void
  onUnavailable: (reason: string) => void
  onSaved: (version: Version) => Promise<void>
  /** Bỏ nháp và mở lại từ version mới nhất. */
  onRestart: () => void
  onToView: () => void
}

type Mode =
  | { kind: "visual"; opened: ReturnType<typeof openMarkdown> }
  | { kind: "html"; text: string }
  | { kind: "source"; text: string; forced: string | null } // forced: lý do không mở được trình sửa trực quan
type Dialog = { kind: "restart" } | { kind: "conflict"; latest: Version } | null
type Start = { base: Version; draft: string | null }

const NO_IMAGES: Record<string, string> = {}
const SOURCE: Live = { ready: true, headings: [], activeHeading: null, positions: null, selection: null }
const UNREADY_MESSAGE = "Chưa tải được bản đã lưu để gắn comment. Hãy thử lại."
const UNCHANGED = "Nội dung chưa đổi nên không tạo version mới."

function open(text: string, isHtml: boolean): Mode {
  if (isHtml) return { kind: "html", text: normalizeSource(text) }
  const opened = openMarkdown(text)
  return isLossless(opened, text) ? { kind: "visual", opened } : { kind: "source", text, forced: "File này phải sửa bằng mã nguồn. Trình sửa trực quan chưa giữ nguyên được mọi ký tự của file." }
}

const clock = () => new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })

/** Chọn nội dung bắt đầu (nháp hoặc version đang xem) rồi tải chữ và bản render của nó. */
export function EditSurface(props: EditProps) {
  const { doc, me, version, auto, onUnavailable } = props
  const [start] = useState<Start>(() => {
    const draft = loadEditDraft(me.id, doc.id)
    const base = doc.versions.find((v) => v.id === draft?.baseVersionId)
    return draft && base ? { base, draft: draft.content } : { base: version, draft: null }
  })
  const textQ = useVersionText(start.base.id)
  const renderQ = useVersionRender(start.base.id)
  // Mở tự động mà version đã lưu không hiển thị được: về Xem, nơi báo đúng lý do và cho thử lại.
  const fallBack = auto && start.draft === null && renderQ.isError
  useEffect(() => { if (fallBack) onUnavailable("Chưa hiển thị được version đã lưu.") }, [fallBack, onUnavailable])
  // Ảnh phải có trước khi dựng trình sửa, nên đợi cả hai lượt tải. Bản render lỗi thì vẫn sửa được.
  if (textQ.isError) return <div className="min-h-0 flex-1 p-6"><QueryError error={textQ.error} onRetry={() => textQ.refetch()} /></div>
  if (textQ.data === undefined || renderQ.isPending) return <div className="min-h-0 flex-1 p-6"><LoadingState label="Đang mở trình sửa…" /></div>
  return <Editing {...props} start={start} savedText={textQ.data} images={renderQ.data?.images ?? NO_IMAGES} />
}

function Editing({ start, savedText, images, ...p }: EditProps & { start: Start; savedText: string; images: Record<string, string> }) {
  const { doc, me, latestNumber, active, auto, lostRole, slot, flushRef, refetchDoc, onDirty, onUnavailable, onSaved, onRestart, onToView, anchors, activeId, onThreadClick, onThreadHidden, onShortcut, onSurface } = p
  const invalidate = useInvalidateDocs(doc.projectId)
  const isHtml = doc.format === "html"
  const readerUrl = `/p/${doc.projectId}/d/${doc.id}`

  // Version đã lưu gần nhất và chữ của nó. Lưu xong thì thay cả hai cùng lúc, không remount.
  const [saved, setSaved] = useState({ base: start.base, text: savedText })
  const rendered = useVersionRender(saved.base.id).data ?? null
  const [mode, setMode] = useState<Mode>(() => open(start.draft ?? savedText, isHtml))
  const [restored, setRestored] = useState(() => start.draft !== null && start.draft !== savedText)
  const [dirty, setDirty] = useState(restored)
  const [draftNote, setDraftNote] = useState<{ ok: boolean; text: string } | null>(restored ? { ok: true, text: "Đang dùng bản nháp" } : null)
  const [busy, setBusy] = useState<"save" | "preview" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ id: string; warnings: Warning[] } | null>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [live, setLive] = useState<Live>(NOT_READY)
  const handle = useRef<Surface>(null)
  const source = useRef<HTMLTextAreaElement>(null)
  const saveButton = useRef<HTMLButtonElement>(null)

  const getContent = useCallback(() => (mode.kind !== "source" ? handle.current?.getContent() : source.current?.value) ?? "", [mode])

  // ---- Bản nháp ----
  const timer = useRef<number | undefined>(undefined)
  const draftOk = useRef(true)
  const done = useRef(false) // đã bỏ nháp: không ghi nháp nữa
  const dirtyRef = useRef(dirty)
  useEffect(() => { dirtyRef.current = dirty }, [dirty])
  const flush = useCallback((): boolean => {
    window.clearTimeout(timer.current)
    timer.current = undefined
    if (done.current) return false
    const text = getContent()
    if (text === saved.text) {
      clearEditDraft(me.id, doc.id)
      setDirty(false)
      setDraftNote(null)
      return false
    }
    const ok = saveEditDraft(me.id, doc.id, { content: text, baseVersionId: saved.base.id })
    draftOk.current = ok
    setDraftNote(ok ? { ok, text: `Đã lưu nháp lúc ${clock()}` } : { ok, text: "Chưa lưu được nháp" })
    return true
  }, [getContent, saved, me.id, doc.id])
  const onChange = useCallback(() => {
    dirtyRef.current = true // Ctrl+S có thể tới trước lần render kế tiếp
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
    }
  }, [])
  // Trang đọc gỡ trình sửa (hết phiên, đổi version) mà chưa kịp qua blocker thì ghi nốt ở đây, lúc trình sửa còn đọc được.
  useLayoutEffect(() => () => {
    try { flushPending.current() } catch { /* trình sửa đã huỷ: nháp gần nhất vẫn còn */ }
    window.clearTimeout(timer.current)
  }, [])
  useLayoutEffect(() => {
    flushRef.current = flush
    return () => { if (flushRef.current === flush) flushRef.current = null }
  }, [flush, flushRef])
  useEffect(() => { onDirty(dirty) }, [dirty, onDirty])
  useEffect(() => () => onDirty(false), [onDirty])

  // Chỉ chặn khi rời đi là mất chữ, tức là không ghi được nháp.
  const wouldLose = dirty && draftNote?.ok === false
  useEffect(() => {
    if (!wouldLose) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [wouldLose])
  // Đổi trang hoặc version trong app cũng ghi nốt trước khi trình sửa bị gỡ. Đổi ?thread= không phải rời trang.
  const blocker = useBlocker(({ currentLocation: a, nextLocation: b }) => {
    if (a.pathname === b.pathname && new URLSearchParams(a.search).get("v") === new URLSearchParams(b.search).get("v")) return false
    flushPending.current()
    return dirtyRef.current && !done.current && !draftOk.current
  })

  // ---- Lưu và xem trước ----
  const fileOf = (text: string) => new File([text], saved.base.filename, { type: isHtml ? "text/html" : "text/markdown" })
  /** Kiểm tra như server để báo ngay. Trả null khi có lỗi. */
  const take = (): string | null => {
    setError(null)
    if (dirty) flush() // hết phiên giữa chừng thì chữ đã nằm trong nháp
    const text = getContent()
    const problem = text.trim() === "" ? "Tài liệu đang trống. Hãy viết ít nhất một dòng." : new Blob([text]).size > MAX_BYTES ? "Tài liệu lớn hơn 2 MB. Hãy bớt nội dung hoặc tách thành nhiều tài liệu." : null
    if (problem) setError(problem)
    return problem ? null : text
  }

  const save = async (against = saved.base.id) => {
    if (busy || lostRole) return
    const text = take()
    if (text === null) return
    if (text === saved.text && against === saved.base.id) { toast.info(UNCHANGED); return }
    setBusy("save")
    try {
      const { version, warnings } = await uploadVersion(doc.id, fileOf(text), () => {}, against)
      invalidate()
      if (version.id === against) toast.info(UNCHANGED)
      else {
        // Ở lại trình sửa: không remount, nên con trỏ và undo còn nguyên. Lần lưu sau so với version vừa lưu.
        clearEditDraft(me.id, doc.id)
        window.clearTimeout(timer.current)
        timer.current = undefined
        setSaved({ base: version, text })
        setDirty(false)
        setRestored(false)
        setDraftNote(null)
        setPreview(null)
        toast.success(`Đã lưu version ${version.number}`)
        if (warnings.length) toast.warning(warnings.map(warningText).join(". "))
        await onSaved(version).catch(() => {})
      }
      setBusy(null)
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== "VERSION_CONFLICT") { setError(uploadErrorText(e)); setBusy(null); return }
      try { setDialog({ kind: "conflict", latest: (await refetchDoc()).versions[0] }) } catch (e2) { setError(uploadErrorText(e2)) }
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
    setError("Bản xem trước đã hết hạn. Hãy bấm Xem trước bản chưa lưu lần nữa.")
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

  // Ctrl+S trong iframe không được lưu: bấm lần nữa (phím tắt của trang này) mới lưu.
  const onSaveKey = () => {
    if (!dirtyRef.current) { toast.info(UNCHANGED); return }
    flushSync(() => setDirty(true)) // nút Lưu phải hết bị khoá thì mới nhận được focus
    saveButton.current?.focus()
    toast.info("Bấm Enter để lưu version mới.")
  }
  const saveRef = useRef(save)
  useEffect(() => { saveRef.current = save })
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "s") return
      e.preventDefault()
      if (!document.querySelector('[role="alertdialog"]')) void saveRef.current()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [active])

  // ---- Dự phòng: mở tự động mà không sửa trực quan được thì về Xem, nhưng không bao giờ khi có nháp hay đã gõ ----
  const quiet = useRef({ auto, noDraft: start.draft === null, onUnavailable })
  useEffect(() => { quiet.current = { auto, noDraft: start.draft === null, onUnavailable } })
  const unavailable = (reason: string) => { if (quiet.current.auto && quiet.current.noDraft && !dirtyRef.current) quiet.current.onUnavailable(reason) }
  const first = useRef(mode)
  useEffect(() => { if (first.current.kind === "source" && first.current.forced) unavailable(first.current.forced) }, [])

  // ---- Surface cho trang đọc ----
  const positionsOfSaved = useMemo<Positions>(() => {
    const out: Positions = {}
    if (rendered) for (const a of anchors) out[a.id] = resolveAnchor(rendered.text, a.anchor)?.start ?? null
    return out
  }, [anchors, rendered])
  const l = mode.kind === "source" ? SOURCE : live
  const surface = useMemo<DocSurface>(() => ({
    ready: l.ready, headings: l.headings, activeHeading: l.activeHeading, positions: l.positions ?? positionsOfSaved,
    selection: preview ? null : l.selection,
    // Anchor tính trên chữ đang sửa rồi đưa về chữ của version đã lưu, vì server chỉ biết version đã lưu.
    getAnchor: () => {
      const raw = preview ? null : handle.current?.rawAnchor()
      if (!raw) return null
      if (!rendered) return { error: UNREADY_MESSAGE }
      const anchor = rebase(raw, rendered.text)
      return anchor ? { anchor, versionId: rendered.versionId } : { error: "Không tìm thấy đoạn này trong version đã lưu. Hãy lưu rồi comment, hoặc chuyển sang Xem." }
    },
    clearSelection: () => handle.current?.clearSelection(),
    focusThread: (id) => {
      if (mode.kind === "source" || preview) toast.info("Hãy về chế độ soạn thảo trực quan để tới đoạn này.")
      else handle.current?.focusThread(id)
    },
    scrollToHeading: (id) => handle.current?.scrollToHeading(id),
    bounds: () => handle.current?.bounds(),
  }), [l, positionsOfSaved, preview, rendered, mode.kind])
  useEffect(() => { if (active) onSurface(surface) }, [active, surface, onSurface])

  const moreMenu = (
    <div className="flex shrink-0 items-center gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" aria-label="Thêm tuỳ chọn" disabled={!!busy}><MoreHorizontal aria-hidden /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => void showPreview()}><Eye aria-hidden /> Xem trước bản chưa lưu</DropdownMenuItem>
          <DropdownMenuItem onSelect={switchMode}>
            {mode.kind !== "source" ? <FileCode aria-hidden /> : <PencilLine aria-hidden />} {mode.kind !== "source" ? "Sửa mã nguồn" : "Soạn thảo trực quan"}
          </DropdownMenuItem>
          {(dirty || restored) && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setDialog({ kind: "restart" })}><Trash2 aria-hidden /> Bỏ thay đổi chưa lưu</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )

  const links = { anchors, activeId, onThreadClick, onThreadHidden, onShortcut, onLive: setLive }
  const sourceLabel = isHtml ? "Mã nguồn HTML" : "Mã nguồn Markdown"
  const leaving = blocker.state === "blocked"
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {slot && active && createPortal(
        <>
          <span role="status" className={draftNote?.ok === false ? "text-xs text-destructive max-md:sr-only" : "truncate text-xs text-muted-foreground max-md:sr-only"}>{draftNote?.text}</span>
          <Button ref={saveButton} type="button" className="h-11 shrink-0 sm:h-9" disabled={!dirty || !!busy || lostRole} onClick={() => void save()}>
            {busy === "save" && <Spinner aria-hidden />} Lưu
          </Button>
        </>, slot)}

      <div className="shrink-0 empty:hidden">
        {error && <Bar role="alert" variant="destructive" title={error} action={<Button type="button" size="icon-sm" variant="ghost" aria-label="Đóng thông báo lỗi" onClick={() => setError(null)}><X aria-hidden /></Button>}>Nội dung bạn viết vẫn còn nguyên.</Bar>}
        {restored && (
          <Bar role="status" title="Đang mở bản nháp bạn viết dở." action={<Button type="button" size="sm" variant="outline" disabled={!!busy} onClick={() => setDialog({ kind: "restart" })}>Bỏ nháp, lấy bản mới nhất</Button>} />
        )}
        {dirty && latestNumber > saved.base.number && (
          <Bar role="status" title={`Đã có version ${latestNumber}. Bạn đang sửa từ version ${saved.base.number}.`}>Bấm Lưu để xem thay đổi của người khác trước khi ghi đè.</Bar>
        )}
        {mode.kind === "source" && mode.forced && <Bar role="status" title={mode.forced} />}
        {mode.kind === "html" && !preview && /<script\b/i.test(mode.text) && (
          <Bar role="status" title="Biểu đồ, tab và phần chỉ hiện khi JavaScript chạy sẽ trống hoặc bị ẩn ở đây."
            action={
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="outline" disabled={!!busy} onClick={onToView}>Chuyển sang Xem</Button>
                <Button type="button" size="sm" variant="outline" disabled={!!busy} onClick={switchMode}>Sửa mã nguồn</Button>
              </div>
            } />
        )}
        {preview && (
          <Bar role="status" title="Đây là bản xem trước, chưa lưu." action={<Button type="button" size="sm" variant="outline" onClick={() => setPreview(null)}>Quay lại sửa</Button>}>
            {preview.warnings.map(warningText).join(". ")}
          </Bar>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        {preview && <PreviewFrame key={preview.id} id={preview.id} onGone={onPreviewGone} />}
        <div hidden={!!preview} className="min-h-0 flex-1">
          {mode.kind === "visual" ? <VisualEditor ref={handle} opened={mode.opened} images={images} disabled={busy === "save"} onChange={onChange} more={moreMenu} {...links} />
            : mode.kind === "html" ? (
              <HtmlEditor ref={handle} docId={doc.id} text={mode.text} fileOf={fileOf} disabled={busy === "save"} onChange={onChange} onSaveKey={onSaveKey} more={moreMenu} {...links}
                onFail={(text, reason) => { setMode({ kind: "source", text, forced: reason }); unavailable(reason) }} />
            ) : (
              <div className="flex h-full flex-col">
                <div className="flex shrink-0 items-center justify-between border-b px-4 py-1"><span className="text-sm text-muted-foreground">{sourceLabel}</span>{moreMenu}</div>
                <Textarea ref={source} id="doc-editor" aria-label={sourceLabel} defaultValue={mode.text} readOnly={busy === "save"} onChange={onChange} spellCheck={false}
                  className="field-sizing-fixed min-h-0 flex-1 resize-none rounded-none border-0 bg-white p-4 font-mono text-base leading-relaxed shadow-none sm:text-sm" />
              </div>
            )}
        </div>
      </div>

      <AlertDialog open={leaving} onOpenChange={(o) => { if (!o && leaving) blocker.reset() }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Thoát khi chưa lưu?</AlertDialogTitle>
            <AlertDialogDescription>Trình duyệt không lưu được bản nháp, nên thoát bây giờ là mất phần bạn vừa sửa.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Tiếp tục sửa</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { discard(); if (blocker.state === "blocked") blocker.proceed() }}>Bỏ bản nháp</AlertDialogAction>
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
                Bạn đang sửa từ version {saved.base.number}. Nếu vẫn lưu bản của bạn, thay đổi ở version {dialog.latest.number} sẽ <strong>không</strong> có trong version mới, nhưng vẫn xem lại được ở version {dialog.latest.number}.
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
