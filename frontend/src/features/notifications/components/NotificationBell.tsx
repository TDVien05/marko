import { useState } from "react"
import { Link } from "react-router-dom"
import { useQueryClient } from "@tanstack/react-query"
import { Bell } from "lucide-react"
import { toast } from "sonner"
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
        <Button variant="ghost" className="relative size-11 sm:size-9" aria-label={unread > 0 ? `Thông báo, ${unread} chưa đọc` : "Thông báo"}>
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
            <div role="status" className="space-y-3 p-3"><span className="sr-only">Đang tải thông báo…</span><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /></div>
          ) : q.isError && !q.data ? (
            <div role="alert" className="space-y-2 p-4 text-sm">
              <p>Không tải được thông báo.</p>
              <Button variant="outline" size="sm" className="h-11 sm:h-8" onClick={() => q.refetch()}>Thử lại</Button>
            </div>
          ) : items.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">Chưa có thông báo nào.</p>
          ) : (
            <ul className="divide-y">
              {items.map((n) => (
                <li key={n.id}>
                  <Link
                    to={notificationPath(n)}
                    state={{ fromNotification: true }}
                    className={cn("block min-h-11 px-3 py-3 text-sm hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none", !n.read && "bg-accent/30")}
                    onClick={() => {
                      setOpen(false)
                      if (!n.read) mark.mutate({ ids: [n.id] })
                      qc.invalidateQueries({ queryKey: threadsKey(n.documentId) })
                      qc.invalidateQueries({ queryKey: documentKey(n.documentId) })
                    }}
                  >
                    <span className={cn("block", !n.read && "font-medium")}>
                      {!n.read && <span className="marker mr-2 text-xs font-semibold">Chưa đọc</span>}
                      {notificationText(n)}
                    </span>
                    {n.excerpt && <span className="mt-1 line-clamp-2 block text-muted-foreground">“{n.excerpt}”</span>}
                    <span className="mt-1 block truncate text-xs text-muted-foreground">{n.documentTitle} · {n.projectName} · {formatRelative(n.createdAt)}</span>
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
