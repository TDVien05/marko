import { useState } from "react"
import { Link } from "react-router-dom"
import { useQueryClient } from "@tanstack/react-query"
import { Bell } from "lucide-react"
import { toast } from "sonner"
import { PersonAvatar } from "@/components/PersonAvatar"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Skeleton } from "@/components/ui/skeleton"
import { threadsKey } from "@/features/comments/api"
import { documentKey } from "@/features/documents/api"
import { errorMessage } from "@/lib/api"
import { formatRelative } from "@/lib/format"
import { notificationPath, notificationText } from "@/lib/notifications"
import { cn } from "@/lib/utils"
import { useMarkRead, useNotifications } from "../api"

export function NotificationBell() {
  const [open, setOpen] = useState(false)
  const q = useNotifications()
  const mark = useMarkRead()
  const qc = useQueryClient()
  const unread = q.data?.unread ?? 0
  const items = q.data?.items ?? []

  const markAll = () => {
    if (items.length === 0) return
    // upTo là nguyên văn createdAt của mục mới nhất, để không đánh dấu thông báo chưa ai thấy.
    mark.mutate({ upTo: items[0].createdAt }, { onError: (e) => toast.error(errorMessage(e)) })
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" className="relative size-11 sm:size-9 pointer-coarse:min-w-11" aria-label={unread > 0 ? `Thông báo, ${unread} chưa đọc` : "Thông báo"}>
          <Bell aria-hidden />
          {unread > 0 && (
            <span aria-hidden className="marker absolute top-0.5 right-0 text-[0.7rem] leading-4 font-semibold tabular-nums">{unread > 99 ? "99+" : unread}</span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(92vw,24rem)] p-0">
        <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
          <h2 className="text-sm font-medium">Thông báo</h2>
          {unread > 0 && <Button variant="ghost" size="sm" className="h-11 sm:h-8" disabled={mark.isPending} onClick={markAll}>Đánh dấu tất cả đã đọc</Button>}
        </div>
        <ScrollArea className="[&_[data-slot=scroll-area-viewport]]:max-h-[70dvh] [&_[data-slot=scroll-area-viewport]>div]:block!">
          {q.isPending ? (
            <div role="status" className="divide-y"><span className="sr-only">Đang tải thông báo…</span>
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex gap-3 px-4 py-3"><Skeleton className="size-8 shrink-0 rounded-full" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-3 w-1/2" /></div></div>
              ))}
            </div>
          ) : q.isError && !q.data ? (
            <div role="alert" className="space-y-2 p-4 text-sm">
              <p>Không tải được thông báo.</p>
              <Button variant="outline" size="sm" className="h-11 sm:h-8" onClick={() => q.refetch()}>Thử lại</Button>
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 p-8 text-center text-sm text-muted-foreground"><Bell aria-hidden className="size-6" /><p>Chưa có thông báo nào.</p></div>
          ) : (
            <ul className="divide-y">
              {items.map((n) => (
                <li key={n.id}>
                  <Link
                    to={notificationPath(n)}
                    state={{ fromNotification: true }}
                    className={cn("flex min-h-11 gap-3 px-4 py-3 text-sm outline-none hover:bg-accent/60 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring/50", !n.read && "bg-accent/40")}
                    onClick={() => {
                      setOpen(false)
                      if (!n.read) mark.mutate({ ids: [n.id] })
                      qc.invalidateQueries({ queryKey: threadsKey(n.documentId) })
                      qc.invalidateQueries({ queryKey: documentKey(n.documentId) })
                    }}
                  >
                    <PersonAvatar name={n.actor?.name ?? "?"} url={n.actor?.avatarUrl} className="mt-0.5 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className={cn("block", !n.read && "font-medium")}>
                        {!n.read && <span className="marker mr-2 text-xs font-semibold">Chưa đọc</span>}
                        {notificationText(n)}
                      </span>
                      {n.excerpt && <span className="mt-1 line-clamp-2 block text-muted-foreground">“{n.excerpt}”</span>}
                      <span className="mt-1 flex text-xs text-muted-foreground"><span className="truncate">{[n.documentTitle, n.projectName].filter(Boolean).join(" · ")}</span><span className="shrink-0 whitespace-pre"> · {formatRelative(n.createdAt)}</span></span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  )
}
