import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Link } from "react-router-dom"
import type { UseQueryResult } from "@tanstack/react-query"
import { ArrowLeft, Download, List, MessageSquarePlus, Pencil, RefreshCw, X } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { ButtonGroup } from "@/components/ui/button-group"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader } from "@/components/ui/empty"
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { SkipLink } from "@/components/SkipLink"
import { UserMenu } from "@/components/UserMenu"
import { useMarkRead, useNotifications } from "@/features/notifications/api"
import { NotificationBell } from "@/features/notifications/components/NotificationBell"
import { useCreateThread } from "@/features/comments/api"
import { activeMentionIds, clearDraft, NEW_SLOT, newDraft } from "@/features/comments/lib/drafts"
import { useDraft } from "@/features/comments/useDraft"
import { useMediaQuery } from "@/hooks/use-media-query"
import { ApiError, errorMessage, get } from "@/lib/api"
import { randomId } from "@/lib/format"
import { idsToRead } from "@/lib/notifications"
import { cn } from "@/lib/utils"
import type { Anchor, DocDetail, Member, Project, ThreadsResponse, User } from "@/lib/types"
import { DRAFT_ID } from "@/viewer/protocol"
import { useViewerBridge, type AnchorItem } from "../useViewerBridge"
import { ThreadPanel, type PanelTab } from "./ThreadPanel"
import { Toc } from "./Toc"

export type Pin = { versionId: string; number: number; readOnly: boolean }

type Props = {
  project: Project
  doc: DocDetail
  pin: Pin
  me: User
  members: Member[]
  threadsQ: UseQueryResult<ThreadsResponse>
  threadParam: string | null
  threadNonce: string
  onThreadParam: (id: string) => void
  onVersionChange: (n: number | null) => void
  onReload: () => Promise<void>
}

export function ReaderView({ project, doc, pin, me, members, threadsQ, threadParam, threadNonce, onThreadParam, onVersionChange, onReload }: Props) {
  const isDesktop = useMediaQuery("(min-width: 1024px)")
  const isAdmin = project.role === "admin"
  const [tab, setTab] = useState<PanelTab>("open")
  const [activeId, setActiveId] = useState<string | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [tocOpen, setTocOpen] = useState(false)
  const [pendingFocus, setPendingFocus] = useState<{ id: string; n: number } | null>(null)
  const [missing, setMissing] = useState<{ reason: "gone" | "version"; versionNumber?: number } | null>(null)
  const [newNotice, setNewNotice] = useState<string | null>(null)
  const [frameError, setFrameError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const [frameKey, setFrameKey] = useState(0)
  const [readId, setReadId] = useState<string | null>(null)
  const handledThread = useRef<string | null>(null)
  const notiQ = useNotifications()
  const { mutate: markRead } = useMarkRead()
  const sentRead = useRef(new Set<string>())

  const newApi = useDraft(me.id, doc.id, NEW_SLOT)
  const draft = pin.readOnly ? null : newApi.draft
  const createThread = useCreateThread(doc.id)

  const allThreads = threadsQ.data?.threads ?? null
  const threads = useMemo(() => (allThreads && pin.readOnly ? allThreads.filter((t) => t.versionNumber === pin.number) : allThreads), [allThreads, pin])
  const openCount = threads?.filter((t) => !t.resolvedAt).length ?? 0

  const anchors = useMemo<AnchorItem[]>(() => {
    const list: AnchorItem[] = []
    for (const t of threads ?? []) if (t.anchor && (!t.resolvedAt || t.id === activeId)) list.push({ id: t.id, anchor: t.anchor })
    if (draft?.anchor) list.push({ id: DRAFT_ID, anchor: draft.anchor })
    return list.slice(0, 501)
  }, [threads, activeId, draft?.anchor])
  const activeForFrame = activeId && anchors.some((a) => a.id === activeId) ? activeId : null

  // Gom các hàm cần giá trị mới nhất để bridge không phải đổi handler.
  const actions = useRef<{ click: (id: string) => void; hidden: (id: string) => void; shortcut: () => void }>({ click: () => {}, hidden: () => {}, shortcut: () => {} })
  const bridge = useViewerBridge({
    anchors, activeId: activeForFrame,
    onThreadClick: (id) => actions.current.click(id),
    onThreadHidden: (id) => actions.current.hidden(id),
    onShortcut: () => actions.current.shortcut(),
  })
  const { selection, setSelection } = bridge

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
    } else if (!isDesktop) setSheetOpen(true)
  }, [allThreads, isDesktop, onThreadParam])

  const startComment = useCallback((anchor: Anchor | null) => {
    if (pin.readOnly) return
    // Đang gửi thì không đụng bản nháp: clear() khi gửi xong sẽ xoá luôn nội dung vừa chuyển sang.
    if (createThread.isPending) { toast.info("Đang gửi comment, vui lòng chờ một chút."); return }
    const cur = newApi.draft
    if (cur && cur.text.trim() && (cur.anchor?.exact ?? null) !== (anchor?.exact ?? null)) {
      setNewNotice("Đã giữ nội dung bạn đang viết và chuyển sang đoạn vừa chọn.")
    } else setNewNotice(null)
    newApi.setDraft(cur ? { ...cur, anchor, versionId: pin.versionId } : newDraft({ anchor, versionId: pin.versionId }))
    setTab("open")
    setSelection(null)
    if (!isDesktop) setSheetOpen(true)
  }, [pin, newApi, isDesktop, setSelection, createThread.isPending])

  useEffect(() => {
    actions.current = {
      click: (id) => selectThread(id, false),
      hidden: () => toast.info("Đoạn này đang bị ẩn trong tài liệu, ví dụ nằm trong tab chưa mở."),
      shortcut: () => {
        if (pin.readOnly) toast.info("Version cũ chỉ đọc, không thêm comment được.")
        else if (selection) startComment(selection.anchor)
        else toast.info("Hãy bôi đen một đoạn văn trước khi comment.")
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
    if (!isDesktop) setSheetOpen(true)
    if (t.anchor) setPendingFocus({ id: t.id, n: Date.now() })
  }, [threadParam, threadNonce, allThreads, threadsQ.isFetching, pin, isDesktop])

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
    if (!pendingFocus || !bridge.ready) return
    const pos = bridge.positions[pendingFocus.id]
    if (pos === undefined) return
    setPendingFocus(null)
    if (typeof pos === "number") bridge.focusThread(pendingFocus.id)
    else toast.info("Đoạn gốc đã thay đổi nên không tìm thấy trong tài liệu này.")
  }, [pendingFocus, bridge])

  useEffect(() => {
    if (!activeId) return
    const el = document.getElementById(`thread-${activeId}`)
    el?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })
  }, [activeId, tab, sheetOpen, threads])

  const readyRef = useRef(bridge.ready)
  readyRef.current = bridge.ready
  useEffect(() => {
    if (bridge.ready) { setFrameError(null); return }
    const t = window.setTimeout(() => setFrameError((e) => e ?? "Tài liệu tải lâu hơn dự kiến hoặc không hiển thị được."), 12_000)
    return () => window.clearTimeout(t)
  }, [bridge.ready, frameKey])

  // Iframe không đọc được body lỗi, nên hỏi lại URL để lấy message của server.
  const checkFrame = () => {
    window.setTimeout(() => {
      if (readyRef.current) return
      get(`/api/versions/${pin.versionId}/render`).catch((e) => {
        if (e instanceof ApiError && !readyRef.current) setFrameError(errorMessage(e)) // body là HTML thì cứ chờ tiếp
      })
    }, 1000)
  }

  const submitNew = () => {
    if (!draft) return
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

  const panel = (
    <ThreadPanel threads={threads} positions={bridge.positions} tab={tab} onTab={setTab} activeId={activeId}
      onSelect={(id) => { selectThread(id, true); setReadId(id) }} projectId={project.id} docId={doc.id} meId={me.id} isAdmin={isAdmin}
      readOnly={pin.readOnly} members={members.filter((m) => m.id !== me.id)} viewedVersion={pin.number}
      newDraft={draft} onStartWholeDoc={() => startComment(null)}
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
  const showToc = bridge.headings.length >= 2
  const frame = bridge.iframeRef.current?.getBoundingClientRect()
  void tick

  const versionSelect = (
    <Select value={String(pin.number)} onValueChange={(v) => onVersionChange(Number(v) === doc.latestVersion ? null : Number(v))}>
      <SelectTrigger className="w-auto min-w-0 gap-2 border-border bg-card font-medium data-[size=default]:h-10 lg:border-transparent lg:bg-transparent lg:hover:bg-accent lg:data-[size=default]:h-9" aria-label="Chọn version">
        <SelectValue>Version {pin.number}{isDesktop && !hasNewVersion && <span className="font-normal text-muted-foreground">{pin.readOnly ? "bản cũ" : "mới nhất"}</span>}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {doc.versions.map((v) => (
          <SelectItem key={v.id} value={String(v.number)}>Version {v.number}{v.number === doc.latestVersion ? " (mới nhất)" : ""}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
  const download = (
    <Button asChild variant={isDesktop ? "ghost" : "outline"} className="h-10 lg:h-9">
      <a href={`/api/versions/${pin.versionId}/download`} download aria-label="Tải về file gốc"><Download aria-hidden /> <span className="hidden xl:inline">Tải về</span></a>
    </Button>
  )

  const edit = isAdmin && doc.format === "markdown" && !pin.readOnly && !hasNewVersion && (
    <Button asChild variant={isDesktop ? "ghost" : "outline"} className="h-10 lg:h-9">
      <Link to={`/p/${project.id}/d/${doc.id}/edit`} aria-label="Sửa tài liệu"><Pencil aria-hidden /> <span className="hidden sm:inline">Sửa</span></Link>
    </Button>
  )

  // Nút Comment nổi cạnh vùng chọn, giới hạn trong viewport.
  let floating: { top: number; left: number } | null = null
  if (isDesktop && selection && !pin.readOnly) {
    if (frame) {
      const r = selection.rect
      if (r.top + r.height > 0 && r.top < frame.height) {
        const w = 120
        const left = Math.min(Math.max(frame.left + r.left + r.width - w / 2, 8), window.innerWidth - w - 8)
        let top = frame.top + r.top + r.height + 8
        if (top + 44 > window.innerHeight - 8) top = frame.top + r.top - 48
        floating = { top: Math.max(8, top), left }
      }
    }
  }

  return (
    <div className="flex h-dvh flex-col">
      <title>{`${doc.title} | Marko`}</title>
      <SkipLink><a href="#doc-frame">Tới nội dung tài liệu</a></SkipLink>
      <header className="shrink-0 bg-background">
        <div className="flex min-h-14 items-center gap-2 px-2 sm:px-4">
          <Button asChild variant="ghost" className="size-11 shrink-0 p-0 font-normal text-muted-foreground sm:size-9 lg:w-auto lg:max-w-44 lg:shrink lg:px-2 xl:max-w-64">
            <Link to={`/p/${project.id}`} aria-label={`Về project ${project.name}`}><ArrowLeft aria-hidden /><span className="hidden truncate lg:inline">{project.name}</span></Link>
          </Button>
          <span aria-hidden className="hidden text-muted-foreground/50 lg:inline">/</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs text-muted-foreground lg:hidden">{project.name}</p>
            <h1 className="truncate text-sm font-semibold sm:text-base">{doc.title}</h1>
          </div>
          <div className="hidden shrink-0 items-center gap-1 lg:flex">
            {versionSelect}{download}{edit}
            <Separator orientation="vertical" className="mx-2 data-[orientation=vertical]:h-5" />
          </div>
          <NotificationBell />
          <UserMenu compact />
        </div>
        <Separator />
        {!isDesktop && (
          <div className="flex items-center gap-2 px-2 py-1.5">
            {showToc && (
              <Popover open={tocOpen} onOpenChange={setTocOpen}>
                <PopoverTrigger asChild><Button variant="outline" className="h-10 max-sm:px-3"><List aria-hidden /><span className="max-sm:sr-only">Mục lục</span></Button></PopoverTrigger>
                <PopoverContent align="start" className="w-[min(92vw,22rem)] p-0">
                  <ScrollArea className="[&_[data-slot=scroll-area-viewport]]:max-h-[70dvh] [&_[data-slot=scroll-area-viewport]>div]:block!">
                    <Toc className="p-2" headings={bridge.headings} activeId={bridge.activeHeading} onJump={(id) => { bridge.scrollToHeading(id); setTocOpen(false) }} />
                  </ScrollArea>
                </PopoverContent>
              </Popover>
            )}
            <ButtonGroup className="min-w-0">{versionSelect}{download}{edit}</ButtonGroup>
            <Button variant="outline" className="ml-auto h-10 shrink-0 max-sm:px-3" onClick={() => setSheetOpen(true)}>
              Thread ({openCount})
            </Button>
          </div>
        )}
      </header>

      {/* Đổi cỡ cột làm iframe dịch chỗ: vẽ lại để nút Comment nổi bám đúng vùng chọn. */}
      <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1" onLayoutChange={() => setTick((t) => t + 1)}>
        {isDesktop && showToc && (
          <ResizablePanel id="toc" defaultSize={256} minSize={180} maxSize={400} groupResizeBehavior="preserve-pixel-size">
            <aside className="flex h-full min-h-0 flex-col">
              <ScrollArea className="min-h-0 flex-1 [&_[data-slot=scroll-area-viewport]>div]:block!">
                <div className="p-3">
                  <h2 className="mb-2 px-2 text-sm font-medium text-muted-foreground">Mục lục</h2>
                  <Toc headings={bridge.headings} activeId={bridge.activeHeading} onJump={bridge.scrollToHeading} />
                </div>
              </ScrollArea>
            </aside>
          </ResizablePanel>
        )}
        {isDesktop && showToc && <ResizableHandle withHandle aria-label="Đổi độ rộng mục lục" />}

        <ResizablePanel id="doc" minSize={320}>
          <section aria-label="Tài liệu" className="flex h-full min-h-0 min-w-0 flex-col">
            <div className="empty:hidden" aria-live="polite">
              {pin.readOnly && (
                <Notice title={`Bạn đang xem version ${pin.number}, không phải bản mới nhất.`}
                  action={<Button size="sm" variant="outline" className="h-10 lg:h-8" onClick={() => onVersionChange(null)}>Xem version mới nhất</Button>}>
                  Chỉ đọc, không thêm comment được.
                </Notice>
              )}
              {hasNewVersion && (
                <Notice icon={<RefreshCw aria-hidden />} title="Có version mới"
                  action={<Button size="sm" variant="outline" className="h-10 lg:h-8" onClick={() => void onReload()}>Tải lại</Button>}>
                  Version {latestNumber}. Bạn vẫn đang xem version {pin.number}.
                </Notice>
              )}
              {missing && (missing.reason === "gone"
                ? <Notice variant="destructive" role="alert" title="Không tìm thấy thread này.">Có thể thread đã bị xoá hoặc link bị sai.</Notice>
                : <Notice variant="destructive" role="alert" title={`Thread này thuộc version ${missing.versionNumber}, không hiện ở version ${pin.number}.`}
                    action={<Button size="sm" variant="outline" className="h-10 lg:h-8" onClick={() => onVersionChange(missing.versionNumber ?? null)}>Mở version {missing.versionNumber}</Button>} />)}
              {threadsQ.isError && threadsQ.data && (
                <Notice role="status" title="Chưa cập nhật được thread mới."
                  action={<Button size="sm" variant="outline" className="h-10 lg:h-8" onClick={() => threadsQ.refetch()}>Thử lại</Button>}>
                  Marko sẽ thử lại.
                </Notice>
              )}
            </div>
            <div className="relative min-h-0 flex-1">
              <iframe
                id="doc-frame"
                key={frameKey}
                onLoad={checkFrame}
                ref={bridge.iframeRef}
                title={`Nội dung tài liệu: ${doc.title}`}
                src={`/api/versions/${pin.versionId}/render`}
                sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
                className="absolute inset-0 size-full border-0 bg-white"
              />
              {!bridge.ready && (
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
            {floating && (
              <Button className="fixed z-40 h-10 shadow-md" style={{ top: floating.top, left: floating.left }} onClick={() => selection && startComment(selection.anchor)}>
                <MessageSquarePlus aria-hidden /> Comment
              </Button>
            )}
          </section>
        </ResizablePanel>

        {isDesktop && <ResizableHandle withHandle aria-label="Đổi độ rộng khung thread" />}
        {isDesktop && (
          <ResizablePanel id="threads" defaultSize={352} minSize={300} maxSize={560} groupResizeBehavior="preserve-pixel-size">
            <aside aria-label="Thread" className="flex h-full min-h-0 flex-col">{panel}</aside>
          </ResizablePanel>
        )}
      </ResizablePanelGroup>

      {!isDesktop && selection && !pin.readOnly && !sheetOpen && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t bg-background p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button className="h-12 w-full text-base" onClick={() => startComment(selection.anchor)}><MessageSquarePlus aria-hidden /> Comment</Button>
        </div>
      )}
      <p className="sr-only" role="status" aria-live="polite">{selection ? "Đã chọn một đoạn văn. Nhấn Ctrl+Alt+M để comment." : ""}</p>

      {!isDesktop && (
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
