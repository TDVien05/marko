import { useState } from "react"
import { Link } from "react-router-dom"
import { CornerDownRight, Link2, RotateCcw, CircleCheck } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { CommentItem } from "@/features/comments/components/CommentItem"
import { Composer } from "@/features/comments/components/Composer"
import { useReply, useResolveThread } from "@/features/comments/api"
import { activeMentionIds, clearDraft, newDraft } from "@/features/comments/lib/drafts"
import { useDraft } from "@/features/comments/useDraft"
import { copyToClipboard } from "@/lib/clipboard"
import { errorMessage } from "@/lib/api"
import { randomId } from "@/lib/format"
import type { Member, Thread } from "@/lib/types"
import { cn } from "@/lib/utils"

type Props = {
  thread: Thread
  projectId: string
  docId: string
  meId: string
  isAdmin: boolean
  readOnly: boolean
  members: Member[]
  selected: boolean
  orphan: boolean
  viewedVersion: number
  onSelect: (id: string) => void
}

export function ThreadCard({ thread, projectId, docId, meId, isAdmin, readOnly, members, selected, orphan, viewedVersion, onSelect }: Props) {
  const resolve = useResolveThread(docId)
  const resolved = thread.resolvedAt !== null
  const comments = [...thread.comments].sort((a, b) => a.createdAt.localeCompare(b.createdAt))

  return (
    <article id={`thread-${thread.id}`} aria-label={`Thread của ${comments.find((c) => c.author)?.author?.name ?? "người dùng"}`}
      onClick={(e) => {
        // Sự kiện từ portal (menu, hộp thoại) vẫn nổi bọt theo cây React; nút, link, ô soạn có việc riêng.
        const t = e.target as Element
        if (!e.currentTarget.contains(t) || t.closest("button, a, [data-slot=composer]")) return
        onSelect(thread.id)
      }} aria-current={selected || undefined}>
      {/* Thread đang chọn: viền mực 2px (ring nên không lệch layout), không chỉ đổi màu nền. */}
      <Card className={cn("gap-3 py-3 shadow-none transition-colors", selected ? "border-primary ring-1 ring-primary" : "cursor-pointer hover:border-input")}>
        <CardHeader className="gap-2 px-3">
            {thread.anchor ? (
              <>
                {orphan && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                    <Badge variant="outline" className="border-amber-700 text-amber-900">Đoạn gốc đã thay đổi</Badge>
                    {thread.versionNumber !== viewedVersion && (
                      <Button asChild variant="link" size="sm" className="h-auto min-h-11 p-0 text-xs lg:min-h-0" onClick={(e) => e.stopPropagation()}>
                        <Link to={`?v=${thread.versionNumber}&thread=${thread.id}`}>Xem ở version {thread.versionNumber}</Link>
                      </Button>
                    )}
                  </div>
                )}
                <Button type="button" variant="secondary" onClick={(e) => { e.stopPropagation(); onSelect(thread.id) }}
                  aria-label={`Đến đoạn được comment: ${thread.anchor.exact.slice(0, 80)}`}
                  className={cn("h-auto min-h-11 w-full justify-start rounded-md px-2 py-1.5 text-left font-normal whitespace-normal lg:min-h-0", selected ? "bg-marker hover:bg-marker" : "bg-marker/30 hover:bg-marker/45")}>
                  <span className="line-clamp-3 min-w-0 break-words">{thread.anchor.exact}</span>
                </Button>
              </>
            ) : <p className="text-xs text-muted-foreground">Comment cho cả tài liệu</p>}
            {resolved && (
              <Badge variant="secondary" className="h-auto whitespace-normal">
                <CircleCheck aria-hidden /> Đã resolve{thread.resolvedBy ? ` bởi ${thread.resolvedBy.name}` : ""}
              </Badge>
            )}
        </CardHeader>
        <CardContent className="flex flex-col gap-3 px-3">
          {comments.map((c) => <CommentItem key={c.id} comment={c} docId={docId} members={members} meId={meId} isAdmin={isAdmin} readOnly={readOnly} />)}
        </CardContent>
        <CardFooter className="flex-wrap gap-1 px-2" onClick={(e) => e.stopPropagation()}>
          {!readOnly && <ReplyBox thread={thread} docId={docId} meId={meId} members={members} />}
          <div className="ml-auto flex gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="size-11 text-muted-foreground hover:text-foreground lg:size-9" aria-label="Sao chép link" onClick={async () => {
                  const ok = await copyToClipboard(`${window.location.origin}/p/${projectId}/d/${docId}?thread=${thread.id}`)
                  if (ok) toast.success("Đã sao chép link thread"); else toast.error("Không sao chép được link")
                }}>
                  <Link2 aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Sao chép link</TooltipContent>
            </Tooltip>
            {!readOnly && (
              <Button variant="ghost" size="sm" className="h-11 font-normal text-muted-foreground hover:text-foreground lg:h-9" disabled={resolve.isPending}
                onClick={() => resolve.mutate({ id: thread.id, resolved: !resolved }, {
                  onSuccess: () => toast.success(resolved ? "Đã mở lại thread" : "Đã resolve thread"),
                  onError: (e) => toast.error(errorMessage(e)),
                })}>
                {resolved ? <><RotateCcw aria-hidden /> Mở lại</> : <><CircleCheck aria-hidden /> Resolve</>}
              </Button>
            )}
          </div>
        </CardFooter>
      </Card>
    </article>
  )
}

function ReplyBox({ thread, docId, meId, members }: { thread: Thread; docId: string; meId: string; members: Member[] }) {
  const { draft, setDraft, clear } = useDraft(meId, docId, thread.id)
  const [open, setOpen] = useState(!!draft?.text)
  const reply = useReply(docId, thread.id)
  const [justFocus, setJustFocus] = useState(false)

  if (!open) {
    return (
      <Button variant="ghost" size="sm" className="h-11 font-normal text-muted-foreground hover:text-foreground lg:h-9" onClick={() => { setOpen(true); setJustFocus(true) }}>
        <CornerDownRight aria-hidden /> Trả lời
      </Button>
    )
  }
  const d = draft ?? newDraft()
  const submit = () => {
    const body = d.text.trim()
    const mentionIds = activeMentionIds(d.text, d.mentions)
    const sig = JSON.stringify([body, mentionIds])
    const ids = d.sentSig && d.sentSig !== sig ? { ...d.ids, comment: randomId() } : d.ids
    setDraft({ ...d, ids, sentSig: sig })
    reply.mutateAsync({ id: ids.comment, body, mentionIds }).then(() => {
      clearDraft(meId, docId, thread.id)
      clear()
      setOpen(false)
      toast.success("Đã gửi trả lời")
    }).catch(() => { /* lỗi hiện ở composer */ })
  }
  return (
    <div className="w-full">
      <Composer label="Trả lời" value={d.text} mentions={d.mentions} members={members} autoFocus={justFocus || undefined}
        onChange={(text, mentions) => setDraft({ ...d, text, mentions })}
        onSubmit={submit} submitting={reply.isPending} error={reply.isError ? errorMessage(reply.error, "Không gửi được trả lời.") : null}
        submitLabel="Trả lời" placeholder="Viết trả lời… Gõ @ để nhắc thành viên"
        onCancel={() => { clear(); setOpen(false) }} />
    </div>
  )
}
