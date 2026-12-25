import { MessageSquare, MessageSquarePlus } from "lucide-react"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from "@/components/ui/empty"
import { Item, ItemContent, ItemDescription } from "@/components/ui/item"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Composer } from "@/features/comments/components/Composer"
import type { Draft } from "@/features/comments/lib/drafts"
import type { Person, Thread } from "@/lib/types"
import { orderOpen, orderResolved, type Positions } from "../lib/order"
import { ThreadCard } from "./ThreadCard"

export type PanelTab = "open" | "resolved"

type Props = {
  threads: Thread[] | null
  positions: Positions
  tab: PanelTab
  onTab: (t: PanelTab) => void
  activeId: string | null
  onSelect: (id: string) => void
  projectId: string
  docId: string
  meId: string
  isAdmin: boolean
  readOnly: boolean
  people: Person[]
  viewedVersion: number
  newDraft: Draft | null
  onStartWholeDoc: () => void
  onNewChange: (text: string, mentions: Draft["mentions"]) => void
  onNewSubmit: () => void
  onNewCancel: () => void
  newSubmitting: boolean
  newError: string | null
  newNotice: string | null
  threadMessage?: React.ReactNode
}

export function ThreadPanel(p: Props) {
  const open = p.threads?.filter((t) => !t.resolvedAt) ?? []
  const resolved = p.threads?.filter((t) => t.resolvedAt) ?? []
  const ordered = orderOpen(open, p.positions)
  const card = (t: Thread, orphan = false) => (
    <li key={t.id}>
      <ThreadCard thread={t} projectId={p.projectId} docId={p.docId} meId={p.meId} isAdmin={p.isAdmin} readOnly={p.readOnly} people={p.people}
        selected={p.activeId === t.id} orphan={orphan} viewedVersion={p.viewedVersion} onSelect={p.onSelect} />
    </li>
  )
  const empty = (text: string) => (
    <Empty className="gap-2 p-6 md:p-6">
      <EmptyHeader>
        <EmptyMedia variant="icon"><MessageSquare aria-hidden /></EmptyMedia>
        <EmptyDescription>{text}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
  return (
    <Tabs value={p.tab} onValueChange={(v) => p.onTab(v as PanelTab)} className="flex h-full min-h-0 flex-col gap-0">
      <div className="flex items-center gap-1 p-2 lg:p-1">
        <TabsList className="min-w-0 flex-1 group-data-[orientation=horizontal]/tabs:h-13 lg:group-data-[orientation=horizontal]/tabs:h-8">
          <TabsTrigger value="open">Đang mở ({open.length})</TabsTrigger>
          <TabsTrigger value="resolved">Đã resolve ({resolved.length})</TabsTrigger>
        </TabsList>
        {!p.readOnly && !p.newDraft && (
          <Hint text="Comment cho cả tài liệu">
            <Button variant="ghost" size="icon" className="size-11 shrink-0 lg:size-8" aria-label="Comment cho cả tài liệu" onClick={p.onStartWholeDoc}><MessageSquarePlus aria-hidden /></Button>
          </Hint>
        )}
      </div>
      <Separator />
      {/* data-vaul-no-drag: cuộn và bôi đen chữ trong danh sách không kéo drawer. Viewport của Radix mặc định display:table nên ép lại thành block để chữ dài xuống dòng. */}
      <ScrollArea data-vaul-no-drag className="min-h-0 flex-1 select-text [&_[data-slot=scroll-area-viewport]>div]:block!">
        <div className="flex flex-col gap-3 p-3">
        {p.threadMessage}
        {p.threads === null ? (
          <div role="status" className="space-y-3"><span className="sr-only">Đang tải thread…</span><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /></div>
        ) : (
          <>
            <TabsContent value="open" className="flex flex-col gap-3">
              {!p.readOnly && p.newDraft && (
                <Card role="region" aria-label="Comment mới" className="gap-3 border-primary py-3 shadow-none ring-1 ring-primary">
                  <CardHeader className="px-3">
                    <CardTitle role="heading" aria-level={3} className="text-sm font-medium">{p.newDraft.anchor ? "Comment cho đoạn đã chọn" : "Comment cho cả tài liệu"}</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-2 px-3">
                    {p.newDraft.anchor && (
                      <Item asChild variant="muted" size="sm" className="gap-0 rounded-md bg-marker px-2 py-1.5">
                        <blockquote><ItemContent><ItemDescription className="line-clamp-3 break-words text-foreground">{p.newDraft.anchor.exact}</ItemDescription></ItemContent></blockquote>
                      </Item>
                    )}
                    {p.newNotice && <p role="status" className="text-xs text-muted-foreground">{p.newNotice}</p>}
                    <Composer label="Nội dung comment" value={p.newDraft.text} mentions={p.newDraft.mentions} people={p.people} autoFocus
                      onChange={p.onNewChange} onSubmit={p.onNewSubmit} onCancel={p.onNewCancel} submitting={p.newSubmitting} error={p.newError} submitLabel="Gửi comment" />
                  </CardContent>
                </Card>
              )}
              {open.length === 0 && !p.newDraft && empty(p.readOnly ? "Version này chưa có thread đang mở." : "Chưa có thread nào đang mở. Bôi đen một đoạn văn để comment.")}
              {ordered.whole.length > 0 && <ul className="flex flex-col gap-3">{ordered.whole.map((t) => card(t))}</ul>}
              {ordered.placed.length > 0 && <ul className="flex flex-col gap-3">{ordered.placed.map((t) => card(t))}</ul>}
              {ordered.orphans.length > 0 && (
                <section aria-labelledby="orphans-h" className="flex flex-col gap-3">
                  <h3 id="orphans-h" className="text-sm font-medium">Đoạn gốc đã thay đổi ({ordered.orphans.length})</h3>
                  <ul className="flex flex-col gap-3">{ordered.orphans.map((t) => card(t, true))}</ul>
                </section>
              )}
            </TabsContent>
            <TabsContent value="resolved" className="flex flex-col gap-3">
              {resolved.length === 0
                ? empty("Chưa có thread nào được resolve.")
                : <ul className="flex flex-col gap-3">{orderResolved(resolved).map((t) => card(t, p.positions[t.id] === null))}</ul>}
            </TabsContent>
          </>
        )}
        </div>
      </ScrollArea>
    </Tabs>
  )
}
