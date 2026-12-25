import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Link, useLocation } from "react-router-dom"
import type { UseQueryResult } from "@tanstack/react-query"
import { ArrowLeft, ChevronDown, Download, Eye, List, LogIn, MessageSquare, MessageSquarePlus, Pencil, RefreshCw, X } from "lucide-react"
import { toast } from "sonner"
import { Logo } from "@/app/AppShell"
import { LoadingState } from "@/components/states"
import { SkipLink } from "@/components/SkipLink"
import { UserMenu } from "@/components/UserMenu"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { ButtonGroup } from "@/components/ui/button-group"
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { useCreateThread } from "@/features/comments/api"
import { activeMentionIds, clearDraft, NEW_SLOT, newDraft } from "@/features/comments/lib/drafts"
import { useDraft } from "@/features/comments/useDraft"
import { DocRowActions } from "@/features/documents/components/DocRowActions"
import { hasEditDraft } from "@/features/editor/lib/draft"
import { useMarkRead, useNotifications } from "@/features/notifications/api"
import { NotificationBell } from "@/features/notifications/components/NotificationBell"
import { ShareButton } from "@/features/sharing/components/ShareButton"
import { useMediaQuery } from "@/hooks/use-media-query"
import { errorMessage } from "@/lib/api"
import { randomId } from "@/lib/format"
import { loginUrl } from "@/lib/next"
import { idsToRead } from "@/lib/notifications"
import { atLeast } from "@/lib/roles"
import { cn } from "@/lib/utils"
import type { Anchor, DocDetail, Person, ThreadsResponse, User, Version } from "@/lib/types"
import { DRAFT_ID } from "@/viewer/protocol"
import { type AnchorItem } from "../useViewerBridge"
import type { DocSurface } from "../surface"
import { ThreadPanel, type PanelTab } from "./ThreadPanel"
import { Toc } from "./Toc"
import { ViewFrame } from "./ViewFrame"

// Trình sửa nặng (Tiptap) nên chỉ tải khi có người được sửa.
const EditSurface = lazy(() => import("@/features/editor/components/EditSurface").then((m) => ({ default: m.EditSurface })))

export type Pin = { versionId: string; number: number; readOnly: boolean }
type Mode = "edit" | "view"

// Tay nắm chỉ hiện khi rê chuột hoặc focus; màn cảm ứng không có hover nên luôn hiện.
const quietHandle = "pointer-fine:[&>div]:opacity-0 hover:[&>div]:opacity-100 focus-visible:[&>div]:opacity-100"

type Props = {
  doc: DocDetail
  pin: Pin
  me: User | null
  people: Person[]
  threadsQ: UseQueryResult<ThreadsResponse>
  threadParam: string | null
  threadNonce: string
  onThreadParam: (id: string) => void
  onVersionChange: (n: number | null) => void
  /** Tải lại tài liệu và dựng lại trang đọc từ version mới nhất. */
  onReload: () => Promise<void>
  onRefetch: () => Promise<DocDetail>
  onSaved: (v: Version) => Promise<void>
  onDirty: (dirty: boolean) => void
}

export function ReaderView({ doc, pin, me, people, threadsQ, threadParam, threadNonce, onThreadParam, onVersionChange, onReload, onRefetch, onSaved, onDirty }: Props) {
  const isDesktop = useMediaQuery("(min-width: 1024px)")
  const loc = useLocation()
  const role = doc.role
  const canEdit = atLeast(role, "editor") && !pin.readOnly
  const canThread = !!me && atLeast(role, "commenter")
  const canComment = canThread && !pin.readOnly
  const isOwner = role === "owner"

  const [tab, setTab] = useState<PanelTab>("open")
  const [activeId, setActiveId] = useState<string | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [panelOpen, setPanelOpen] = useState<boolean | null>(null) // desktop; null: chờ tải thread xong mới biết
  const [tocOpen, setTocOpen] = useState(false)
  const [pendingFocus, setPendingFocus] = useState<{ id: string; n: number } | null>(null)
  const [missing, setMissing] = useState<{ reason: "gone" | "version"; versionNumber?: number } | null>(null)
  const [newNotice, setNewNotice] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const [readId, setReadId] = useState<string | null>(null)
  const handledThread = useRef<string | null>(null)
  const notiQ = useNotifications(!!me)
  const { mutate: markRead } = useMarkRead()
  const sentRead = useRef(new Set<string>())

  // Chế độ: sửa thẳng khi mở nếu được và đủ rộng (hoặc có nháp dở); không nhớ qua lần mở sau.
  const [draftAtOpen] = useState(() => !!me && canEdit && hasEditDraft(me.id, doc))
  const [mode, setMode] = useState<Mode>(() => (canEdit && (isDesktop || draftAtOpen) ? "edit" : "view"))
  const [auto, setAuto] = useState(() => canEdit && isDesktop && !draftAtOpen)
  const [visited, setVisited] = useState(mode === "edit")
  const [dirty, setDirty] = useState(false)
  const [unavailable, setUnavailable] = useState<string | null>(null)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [menuSlot, setMenuSlot] = useState<HTMLElement | null>(null)
  const flushRef = useRef<(() => boolean) | null>(null)
  const [viewS, setViewS] = useState<DocSurface | null>(null)
  const [editS, setEditS] = useState<DocSurface | null>(null)
  // Mất quyền sửa khi còn chữ chưa lưu thì giữ trình sửa (khoá Lưu), chữ vẫn ở bản nháp.
  const editMounted = visited && (canEdit || dirty)
  const lostRole = visited && !canEdit && dirty
  const editing = mode === "edit" && editMounted
  const surface = editing ? editS : viewS

  const handleDirty = useCallback((d: boolean) => { setDirty(d); onDirty(d) }, [onDirty])
  const pick = (m: Mode) => {
    setMode(m)
    setAuto(false)
    if (m === "edit") { setVisited(true); setUnavailable(null) }
    else setViewS(null) // khung Xem được dựng lại: chờ nó sẵn sàng rồi mới cuộn
    if (activeForFrame) setPendingFocus({ id: activeForFrame, n: Date.now() })
  }
  const onUnavailable = useCallback((reason: string) => { setMode("view"); setUnavailable(reason) }, [])
  const flush = () => { flushRef.current?.() }
  const reload = async () => { flush(); await onReload() }
  const changeVersion = (n: number | null) => { flush(); onVersionChange(n) }

  const newApi = useDraft(me?.id ?? "", doc.id, NEW_SLOT)
  const draft = canComment ? newApi.draft : null
  const createThread = useCreateThread(doc.id)

  const allThreads = threadsQ.data?.threads ?? null
  const threads = useMemo(() => (allThreads && pin.readOnly ? allThreads.filter((t) => t.versionNumber === pin.number) : allThreads), [allThreads, pin])
  const openCount = threads?.filter((t) => !t.resolvedAt).length ?? 0
  // Chỉ quyết định một lần lúc mở: chưa có gì để đọc thì nhường chỗ cho tài liệu, sau đó cột không tự nhảy.
  if (panelOpen === null && threads) setPanelOpen(openCount > 0 || !!draft)
  const showThreads = useCallback(() => { if (isDesktop) setPanelOpen(true); else setSheetOpen(true) }, [isDesktop])

  const anchors = useMemo<AnchorItem[]>(() => {
    const list: AnchorItem[] = []
    for (const t of threads ?? []) if (t.anchor && (!t.resolvedAt || t.id === activeId)) list.push({ id: t.id, anchor: t.anchor })
    if (draft?.anchor) list.push({ id: DRAFT_ID, anchor: draft.anchor })
    return list.slice(0, 501)
  }, [threads, activeId, draft?.anchor])
  const activeForFrame = activeId && anchors.some((a) => a.id === activeId) ? activeId : null

  // Gom các hàm cần giá trị mới nhất để bề mặt không phải đổi handler.
  const actions = useRef<{ click: (id: string) => void; hidden: (id: string) => void; shortcut: () => void }>({ click: () => {}, hidden: () => {}, shortcut: () => {} })
  const onThreadClick = useCallback((id: string) => actions.current.click(id), [])
  const onThreadHidden = useCallback((id: string) => actions.current.hidden(id), [])
  const onShortcut = useCallback(() => actions.current.shortcut(), [])

  const selectThread = useCallback((id: string, focusDoc: boolean) => {
    const t = allThreads?.find((x) => x.id === id)
    if (!t) return
    setActiveId(id)
    setTab(t.resolvedAt ? "resolved" : "open")
    handledThread.current = `${id}:`
    onThreadParam(id)
    if (focusDoc && t.anchor) {
      setPendingFocus({ id, n: Date.now() })
      if (!isDesktop) setSheetOpen(false)
    } else showThreads()
  }, [allThreads, isDesktop, showThreads, onThreadParam])

  const startComment = useCallback((anchor: Anchor | null, versionId: string) => {
    if (!canComment) return
    // Đang gửi thì không đụng bản nháp: clear() khi gửi xong sẽ xoá luôn nội dung vừa chuyển sang.
    if (createThread.isPending) { toast.info("Đang gửi comment, vui lòng chờ một chút."); return }
    const cur = newApi.draft
    if (cur && cur.text.trim() && (cur.anchor?.exact ?? null) !== (anchor?.exact ?? null)) {
      setNewNotice("Đã giữ nội dung bạn đang viết và chuyển sang đoạn vừa chọn.")
    } else setNewNotice(null)
    newApi.setDraft(cur ? { ...cur, anchor, versionId } : newDraft({ anchor, versionId }))
    setTab("open")
    surface?.clearSelection()
    showThreads()
  }, [canComment, newApi, showThreads, surface, createThread.isPending])

  // Anchor của vùng đang chọn: ở trình sửa đã được đưa về chữ của version đã lưu, hoặc báo lỗi để người dùng biết vì sao.
  const commentOnSelection = useCallback(() => {
    const r = surface?.getAnchor()
    if (!r) toast.info("Hãy bôi đen một đoạn văn trước khi comment.")
    else if ("error" in r) toast.info(r.error)
    else startComment(r.anchor, r.versionId)
  }, [surface, startComment])

  useEffect(() => {
    actions.current = {
      click: (id) => selectThread(id, false),
      hidden: () => toast.info("Đoạn này đang bị ẩn trong tài liệu, ví dụ nằm trong tab chưa mở."),
      shortcut: () => {
        if (!me) toast.info("Hãy đăng nhập để bình luận.")
        else if (!canThread) toast.info("Bạn chỉ có quyền xem tài liệu này.")
        else if (pin.readOnly) toast.info("Version cũ chỉ đọc, không thêm comment được.")
        else commentOnSelection()
      },
    }
  })

  // Phím tắt Ctrl/Cmd+Alt+M khi focus ở trang cha (khi focus ở iframe, viewer gửi message).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.altKey && e.code === "KeyM") { e.preventDefault(); actions.current.shortcut() }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  useEffect(() => {
    const onResize = () => setTick((t) => t + 1)
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [])

  // ?thread=id: mở đúng tab, chọn thread, cuộn tài liệu tới đoạn.
  useEffect(() => {
    const key = `${threadParam}:${threadNonce}`
    if (!threadParam || handledThread.current === key || !allThreads) return
    const t = allThreads.find((x) => x.id === threadParam)
    if (!t) {
      // Thông báo có thể đến trước lần poll thread: chờ lần tải xong rồi mới báo không thấy.
      if (!threadsQ.isFetching) setMissing({ reason: "gone" })
      return
    }
    handledThread.current = key
    if (pin.readOnly && t.versionNumber !== pin.number) { setMissing({ reason: "version", versionNumber: t.versionNumber }); return }
    setMissing(null)
    setActiveId(t.id)
    setReadId(t.id)
    setTab(t.resolvedAt ? "resolved" : "open")
    showThreads()
    if (t.anchor) setPendingFocus({ id: t.id, n: Date.now() })
  }, [threadParam, threadNonce, allThreads, threadsQ.isFetching, pin, showThreads])

  // Đánh dấu đã đọc: thread đang mở từ URL hoặc panel, và version đã xem. Không đặt trong message của iframe.
  const toRead = useMemo(() => idsToRead(notiQ.data?.items ?? [], doc.id, readId, pin.number), [notiQ.data, doc.id, readId, pin.number])
  useEffect(() => {
    const ids = toRead.filter((id) => !sentRead.current.has(id)).slice(0, 50)
    if (ids.length === 0) return
    ids.forEach((id) => sentRead.current.add(id))
    // Lỗi thì bỏ khỏi tập đã gửi để lần poll sau thử lại, không gọi lặp ngay.
    markRead({ ids }, { onError: () => ids.forEach((id) => sentRead.current.delete(id)) })
  }, [toRead, markRead])

  useEffect(() => {
    if (!pendingFocus || !surface?.ready) return
    const pos = surface.positions[pendingFocus.id]
    if (pos === undefined) return
    setPendingFocus(null)
    if (typeof pos === "number") surface.focusThread(pendingFocus.id)
    else toast.info("Đoạn gốc đã thay đổi nên không tìm thấy trong tài liệu này.")
  }, [pendingFocus, surface])

  useEffect(() => {
    if (!activeId) return
    const el = document.getElementById(`thread-${activeId}`)
    el?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })
  }, [activeId, tab, sheetOpen, threads])

  const submitNew = () => {
    if (!draft || !me) return
    const body = draft.text.trim()
    const mentionIds = activeMentionIds(draft.text, draft.mentions)
    const anchor = draft.anchor ?? null
    const versionId = draft.versionId ?? pin.versionId
    const sig = JSON.stringify([body, mentionIds, anchor, versionId])
    // Nội dung đã đổi sau một lần gửi chưa rõ kết quả thì dùng ID mới, còn lại giữ ID để gửi lại không bị trùng.
    const ids = draft.sentSig && draft.sentSig !== sig ? { thread: randomId(), comment: randomId() } : draft.ids
    newApi.setDraft({ ...draft, ids, sentSig: sig })
    createThread.mutateAsync({ id: ids.thread, commentId: ids.comment, versionId, anchor, body, mentionIds }).then((t) => {
      clearDraft(me.id, doc.id, NEW_SLOT)
      newApi.clear()
      setNewNotice(null)
      setTab("open")
      setActiveId(t.id)
      handledThread.current = `${t.id}:`
      onThreadParam(t.id)
      toast.success("Đã gửi comment")
    }).catch(() => { /* lỗi hiện ở composer */ })
  }

  const panel = me && canThread && (
    <ThreadPanel threads={threads} positions={surface?.positions ?? {}} tab={tab} onTab={setTab} activeId={activeId}
      onSelect={(id) => { selectThread(id, true); setReadId(id) }} projectId={doc.projectId} docId={doc.id} meId={me.id} isAdmin={isOwner}
      readOnly={pin.readOnly} people={people.filter((m) => m.id !== me.id)} viewedVersion={pin.number}
      newDraft={draft} onStartWholeDoc={() => startComment(null, pin.versionId)}
      onNewChange={(text, mentions) => newApi.setDraft(draft ? { ...draft, text, mentions } : null)}
      onNewSubmit={submitNew} newSubmitting={createThread.isPending} newNotice={newNotice}
      onNewCancel={() => { newApi.clear(); createThread.reset(); setNewNotice(null) }}
      newError={createThread.isError ? errorMessage(createThread.error, "Không gửi được comment.") : null}
      threadMessage={threadsQ.isError && !threadsQ.data ? (
        <Alert variant="destructive" role="alert">
          <AlertTitle className="line-clamp-none">Không tải được thread.</AlertTitle>
          <div className="col-start-2 mt-2"><Button size="sm" variant="outline" className="h-11 lg:h-8" onClick={() => threadsQ.refetch()}>Thử lại</Button></div>
        </Alert>
      ) : null} />
  )

  const latestNumber = threadsQ.data ? Math.max(threadsQ.data.latestVersion, doc.latestVersion) : doc.latestVersion
  const hasNewVersion = !pin.readOnly && latestNumber > pin.number
  const headings = surface?.headings ?? []
  const showToc = headings.length >= 2
  const frame = surface?.bounds()
  const selection = surface?.selection ?? null
  void tick

  const versionSelect = (
    <Select value={String(pin.number)} onValueChange={(v) => changeVersion(Number(v) === doc.latestVersion ? null : Number(v))}>
      <SelectTrigger className="w-auto min-w-0 gap-2 border-border bg-card font-medium data-[size=default]:h-11 lg:border-transparent lg:px-2 lg:font-normal lg:text-muted-foreground lg:bg-transparent lg:hover:bg-accent lg:data-[size=default]:h-9" aria-label="Chọn version">
        <SelectValue>Version {pin.number}{isDesktop && pin.readOnly && <span>bản cũ</span>}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {doc.versions.map((v) => (
          <SelectItem key={v.id} value={String(v.number)}>Version {v.number}{v.number === doc.latestVersion ? " (mới nhất)" : ""}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
  const downloadUrl = `/api/versions/${pin.versionId}/download`
  const download = (
    <Button asChild variant={isDesktop ? "ghost" : "outline"} className="h-11 lg:h-9">
      <a href={downloadUrl} download aria-label="Tải về file gốc"><Download aria-hidden /> <span className="hidden xl:inline">Tải về</span></a>
    </Button>
  )
  const modeLabel = mode === "edit" && editMounted ? "Chỉnh sửa" : "Xem"
  const modeMenu = canEdit && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant={isDesktop ? "ghost" : "outline"} className="h-11 lg:h-9" aria-label={`Chế độ: ${modeLabel}`}>
          {modeLabel === "Xem" ? <Eye aria-hidden /> : <Pencil aria-hidden />} <span className="hidden sm:inline">{modeLabel}</span> <ChevronDown aria-hidden className="size-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={modeLabel === "Xem" ? "view" : "edit"} onValueChange={(v) => pick(v as Mode)}>
          <DropdownMenuRadioItem value="edit">Chỉnh sửa</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="view">Xem</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  const login = !me && (
    <Button asChild variant="outline" className="h-11 shrink-0 max-sm:min-w-11 max-sm:px-0 sm:h-9">
      <Link to={loginUrl(loc.pathname + loc.search)}>
        <LogIn aria-hidden />
        <span className="max-sm:sr-only">{doc.linkRole === "editor" ? "Đăng nhập để sửa" : doc.linkRole === "commenter" ? "Đăng nhập để bình luận" : "Đăng nhập"}</span>
      </Link>
    </Button>
  )
  const share = doc.canShare && <ShareButton doc={doc} />
  // Từ lg, editor tải về trong menu "…"; người không có menu đó và màn hẹp thì có nút riêng.
  const inMenu = isDesktop && atLeast(role, "editor")
  const rowActions = (items?: React.ReactNode) => atLeast(role, "editor") && (
    <DocRowActions doc={doc} canDelete={false} onImagesChanged={() => void reload()}>
      {items}
      {inMenu && <DropdownMenuItem asChild><a href={downloadUrl} download><Download aria-hidden /> Tải về file gốc</a></DropdownMenuItem>}
    </DocRowActions>
  )
  // Khi sửa, EditSurface vẽ menu này kèm các mục của trình sửa.
  const docMenu = <div ref={setMenuSlot} className="shrink-0 empty:hidden">{!editing && rowActions()}</div>

  // Nút Comment nổi cạnh vùng chọn, giới hạn trong viewport.
  let floating: { top: number; left: number } | null = null
  if (isDesktop && selection && canComment && frame) {
    if (selection.top + selection.height > 0 && selection.top < frame.height) {
      const w = 120
      const left = Math.min(Math.max(frame.left + selection.left + selection.width - w / 2, 8), window.innerWidth - w - 8)
      let top = frame.top + selection.top + selection.height + 8
      if (top + 44 > window.innerHeight - 8) top = frame.top + selection.top - 48
      floating = { top: Math.max(8, top), left }
    }
  }

  const reloadButton = <Button size="sm" variant="outline" className="h-11 lg:h-8" onClick={() => void reload()}>Tải lại</Button>
  return (
    <div className="flex h-dvh flex-col">
      <title>{`${doc.title} | Marko`}</title>
      <SkipLink><a href={editing ? "#doc-editor" : "#doc-frame"}>{editing ? "Tới nội dung đang sửa" : "Tới nội dung tài liệu"}</a></SkipLink>
      <header className="shrink-0 bg-background">
        <div className="flex min-h-14 items-center gap-2 px-2 sm:px-4 lg:min-h-12 lg:gap-1">
          {doc.project ? (
            <Button asChild variant="ghost" className="size-11 shrink-0 p-0 font-normal text-muted-foreground sm:size-9 lg:w-auto lg:max-w-44 lg:shrink lg:px-2 xl:max-w-64">
              <Link to={`/p/${doc.project.id}`} aria-label={`Về project ${doc.project.name}`}><ArrowLeft aria-hidden /><span className="hidden truncate lg:inline">{doc.project.name}</span></Link>
            </Button>
          ) : <Logo />}
          <span aria-hidden className="mx-1 hidden text-muted-foreground/50 lg:inline">/</span>
          <div className="min-w-0 max-lg:flex-1">
            {doc.project && <p className="truncate text-xs text-muted-foreground lg:hidden">{doc.project.name}</p>}
            <h1 className="truncate text-sm font-semibold sm:text-base">{doc.title}</h1>
          </div>
          {isDesktop && <div className="flex shrink-0 grow items-center">{atLeast(role, "commenter") && versionSelect}</div>}
          {/* EditSurface vẽ trạng thái nháp và nút Lưu vào đây. */}
          <div ref={setSlot} className="flex min-w-0 shrink-0 items-center gap-2 empty:hidden" />
          {isDesktop && modeMenu}
          {isDesktop && canThread && (
            <Button variant="ghost" className="h-9 shrink-0" aria-label={`Thread (${openCount})`} aria-expanded={!!panelOpen} onClick={() => setPanelOpen(!panelOpen)}>
              <MessageSquare aria-hidden /> {openCount}
            </Button>
          )}
          {share}
          {isDesktop && !inMenu && download}
          {isDesktop && docMenu}
          <Separator orientation="vertical" className="mx-1 hidden data-[orientation=vertical]:h-5 lg:block" />
          {me ? <><NotificationBell /><UserMenu compact /></> : login}
        </div>
        <Separator />
        {!isDesktop && (
          <div className="flex items-center gap-2 px-2 py-1.5 max-sm:flex-wrap">
            <div className="flex min-w-0 flex-1 items-center gap-2 max-sm:basis-full">
            {showToc && (
              <Popover open={tocOpen} onOpenChange={setTocOpen}>
                <PopoverTrigger asChild><Button variant="outline" className="h-11 max-sm:px-3"><List aria-hidden /><span className="max-sm:sr-only">Mục lục</span></Button></PopoverTrigger>
                <PopoverContent align="start" className="w-[min(92vw,22rem)] p-0">
                  <ScrollArea className="[&_[data-slot=scroll-area-viewport]]:max-h-[70dvh] [&_[data-slot=scroll-area-viewport]>div]:block!">
                    <Toc className="p-2" headings={headings} activeId={surface?.activeHeading ?? null} onJump={(id) => { surface?.scrollToHeading(id); setTocOpen(false) }} />
                  </ScrollArea>
                </PopoverContent>
              </Popover>
            )}
            <ButtonGroup className="min-w-0">{atLeast(role, "commenter") && versionSelect}{download}</ButtonGroup>
            {canThread && (
              <Button variant="outline" className="ml-auto h-11 shrink-0 max-sm:px-3" onClick={() => setSheetOpen(true)}>
                Thread ({openCount})
              </Button>
            )}
            </div>
            {/* Đứng sau Thread: màn hình hẹp thì các nút của người sửa xuống hàng, hàng chính giữ nguyên. */}
            {modeMenu}
            {docMenu}
            {editing && canComment && (
              <Button variant="outline" className="h-11 shrink-0" disabled={!selection} onClick={commentOnSelection}><MessageSquarePlus aria-hidden /> Comment</Button>
            )}
          </div>
        )}
      </header>

      {/* Đổi cỡ cột làm khung tài liệu dịch chỗ: vẽ lại để nút Comment nổi bám đúng vùng chọn. */}
      <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1" onLayoutChange={() => setTick((t) => t + 1)}>
        {isDesktop && showToc && (
          <ResizablePanel id="toc" defaultSize={256} minSize={180} maxSize={400} groupResizeBehavior="preserve-pixel-size">
            <aside className="flex h-full min-h-0 flex-col">
              <ScrollArea className="min-h-0 flex-1 [&_[data-slot=scroll-area-viewport]>div]:block!">
                <div className="p-3">
                  <h2 className="mb-1 px-2 text-xs font-medium text-muted-foreground">Mục lục</h2>
                  <Toc headings={headings} activeId={surface?.activeHeading ?? null} onJump={(id) => surface?.scrollToHeading(id)} />
                </div>
              </ScrollArea>
            </aside>
          </ResizablePanel>
        )}
        {isDesktop && showToc && <ResizableHandle withHandle className={quietHandle} aria-label="Đổi độ rộng mục lục" />}

        <ResizablePanel id="doc" minSize={320}>
          <section aria-label="Tài liệu" className="flex h-full min-h-0 min-w-0 flex-col">
            <div className="empty:hidden" aria-live="polite">
              {pin.readOnly && (
                <Notice title={`Bạn đang xem version ${pin.number}, không phải bản mới nhất.`}
                  action={<Button size="sm" variant="outline" className="h-11 lg:h-8" onClick={() => changeVersion(null)}>Xem version mới nhất</Button>}>
                  Chỉ đọc, không thêm comment được.
                </Notice>
              )}
              {hasNewVersion && !dirty && (
                <Notice icon={<RefreshCw aria-hidden />} title="Có version mới" action={reloadButton}>
                  Version {latestNumber}. Bạn vẫn đang xem version {pin.number}.
                </Notice>
              )}
              {lostRole && (
                <Notice variant="destructive" role="alert" title="Bạn không còn quyền sửa tài liệu này.">Phần bạn viết vẫn ở bản nháp trên trình duyệt này.</Notice>
              )}
              {unavailable && !editing && (
                <Notice title={unavailable} action={<Button size="icon-sm" variant="ghost" aria-label="Đóng thông báo" onClick={() => setUnavailable(null)}><X aria-hidden /></Button>}>
                  Bạn vẫn sửa được bằng menu Chế độ.
                </Notice>
              )}
              {dirty && editMounted && !editing && (
                <Notice title="Bạn có thay đổi chưa lưu. Đây là bản đã lưu." action={<Button size="sm" variant="outline" className="h-11 lg:h-8" onClick={() => pick("edit")}>Tiếp tục sửa</Button>} />
              )}
              {missing && (missing.reason === "gone"
                ? <Notice variant="destructive" role="alert" title="Không tìm thấy thread này.">Có thể thread đã bị xoá hoặc link bị sai.</Notice>
                : <Notice variant="destructive" role="alert" title={`Thread này thuộc version ${missing.versionNumber}, không hiện ở version ${pin.number}.`}
                    action={<Button size="sm" variant="outline" className="h-11 lg:h-8" onClick={() => changeVersion(missing.versionNumber ?? null)}>Mở version {missing.versionNumber}</Button>} />)}
              {threadsQ.isError && threadsQ.data && (
                <Notice role="status" title="Chưa cập nhật được thread mới."
                  action={<Button size="sm" variant="outline" className="h-11 lg:h-8" onClick={() => threadsQ.refetch()}>Thử lại</Button>}>
                  Marko sẽ thử lại.
                </Notice>
              )}
            </div>
            <div className="flex min-h-0 flex-1 flex-col">
              {!editing && (
                <ViewFrame versionId={pin.versionId} title={doc.title} onReload={() => void reload()}
                  anchors={anchors} activeId={activeForFrame} onThreadClick={onThreadClick} onThreadHidden={onThreadHidden} onShortcut={onShortcut} onSurface={setViewS} />
              )}
              {me && editMounted && (
                <div hidden={!editing} className="flex min-h-0 flex-1 flex-col">
                  <Suspense fallback={<div className="p-6"><LoadingState label="Đang mở trình sửa…" /></div>}>
                    <EditSurface doc={doc} me={me} latestNumber={latestNumber} version={doc.versions.find((v) => v.id === pin.versionId) ?? doc.versions[0]}
                      active={editing} auto={auto} lostRole={lostRole} slot={slot} menuSlot={menuSlot} actions={rowActions} flushRef={flushRef} refetchDoc={onRefetch}
                      onDirty={handleDirty} onUnavailable={onUnavailable} onSaved={onSaved} onRestart={() => void onReload()} onToView={() => pick("view")}
                      anchors={anchors} activeId={activeForFrame} onThreadClick={onThreadClick} onThreadHidden={onThreadHidden} onShortcut={onShortcut} onSurface={setEditS} />
                  </Suspense>
                </div>
              )}
            </div>
            {floating && (
              <Button className="fixed z-40 h-10 shadow-md" style={{ top: floating.top, left: floating.left }} onClick={commentOnSelection}>
                <MessageSquarePlus aria-hidden /> Comment
              </Button>
            )}
          </section>
        </ResizablePanel>

        {isDesktop && panel && panelOpen && <ResizableHandle withHandle className={quietHandle} aria-label="Đổi độ rộng khung thread" />}
        {isDesktop && panel && panelOpen && (
          <ResizablePanel id="threads" defaultSize={352} minSize={300} maxSize={560} groupResizeBehavior="preserve-pixel-size">
            <aside aria-label="Thread" className="flex h-full min-h-0 flex-col">{panel}</aside>
          </ResizablePanel>
        )}
      </ResizablePanelGroup>

      {!isDesktop && selection && canComment && !editing && !sheetOpen && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t bg-background p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button className="h-12 w-full text-base" onClick={commentOnSelection}><MessageSquarePlus aria-hidden /> Comment</Button>
        </div>
      )}
      <p className="sr-only" role="status" aria-live="polite">{selection && canComment ? "Đã chọn một đoạn văn. Nhấn Ctrl+Alt+M để comment." : ""}</p>

      {!isDesktop && panel && (
        <Drawer open={sheetOpen} onOpenChange={setSheetOpen} autoFocus>
          <DrawerContent className="h-[80dvh] gap-0"
            // Escape khi đang mở gợi ý mention chỉ đóng gợi ý, không đóng drawer.
            onEscapeKeyDown={(e) => { if (document.activeElement?.getAttribute("aria-expanded") === "true") e.preventDefault() }}>
            <DrawerHeader className="relative border-b py-3 pr-14 group-data-[vaul-drawer-direction=bottom]/drawer-content:text-left">
              <DrawerTitle>Thread ({openCount} đang mở)</DrawerTitle>
              <DrawerDescription className="sr-only">Danh sách thread và comment của tài liệu</DrawerDescription>
              <DrawerClose asChild>
                <Button variant="ghost" size="icon" className="absolute top-1 right-2 size-11" aria-label="Đóng"><X aria-hidden /></Button>
              </DrawerClose>
            </DrawerHeader>
            <div className="min-h-0 flex-1">{panel}</div>
          </DrawerContent>
        </Drawer>
      )}
    </div>
  )
}

function Notice({ icon, title, children, action, className, ...alertProps }: { icon?: React.ReactNode; title: string; action?: React.ReactNode } & React.ComponentProps<typeof Alert>) {
  return (
    <Alert className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 rounded-none border-x-0 border-t-0 py-2 [&>svg]:translate-y-0", className)} {...alertProps}>
      {icon}
      <div className="min-w-0 flex-1 basis-60">
        <AlertTitle className="line-clamp-none">{title}</AlertTitle>
        {children && <AlertDescription>{children}</AlertDescription>}
      </div>
      {action && <div className="ml-auto shrink-0">{action}</div>}
    </Alert>
  )
}
