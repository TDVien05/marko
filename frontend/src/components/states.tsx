import type { ReactNode } from "react"
import { Link } from "react-router-dom"
import { CircleAlert, FileQuestion, Inbox } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { ApiError } from "@/lib/api"

export function LoadingState({ label = "Đang tải…", children }: { label?: string; children?: ReactNode }) {
  return (
    <div role="status" aria-live="polite" className={children ? undefined : "space-y-3 py-4"}>
      <span className="sr-only">{label}</span>
      {children ?? (
        <>
          <Skeleton className="h-6 w-1/3" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-2/3" />
        </>
      )}
    </div>
  )
}

export function ErrorState({ error, onRetry, title = "Không tải được dữ liệu" }: { error: unknown; onRetry?: () => void; title?: string }) {
  const msg = error instanceof ApiError ? error.message : "Có lỗi xảy ra. Hãy thử lại."
  return (
    <Empty role="alert">
      <EmptyHeader>
        <EmptyMedia variant="icon"><CircleAlert aria-hidden /></EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{msg}</EmptyDescription>
      </EmptyHeader>
      {onRetry && <EmptyContent><Button variant="outline" onClick={onRetry}>Thử lại</Button></EmptyContent>}
    </Empty>
  )
}

export function NotFoundState({ title = "Không tìm thấy trang", description = "Trang không tồn tại hoặc bạn không có quyền xem.", backTo = "/", backLabel = "Về trang chủ" }: {
  title?: string; description?: string; backTo?: string; backLabel?: string
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon"><FileQuestion aria-hidden /></EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent><Button asChild variant="outline"><Link to={backTo}>{backLabel}</Link></Button></EmptyContent>
    </Empty>
  )
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon"><Inbox aria-hidden /></EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  )
}

/** Lỗi theo mã: 404 là không tìm thấy, còn lại là lỗi kèm nút thử lại. */
export function QueryError({ error, onRetry, notFound }: { error: unknown; onRetry: () => void; notFound?: Parameters<typeof NotFoundState>[0] }) {
  if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return <NotFoundState {...notFound} />
  return <ErrorState error={error} onRetry={onRetry} />
}
