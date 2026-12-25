import { Link } from "react-router-dom"
import { MessageSquare } from "lucide-react"
import { EmptyState, LoadingState, QueryError } from "@/components/states"
import { Skeleton } from "@/components/ui/skeleton"
import { useProjectContext } from "@/features/projects/useProjectContext"
import { formatDateTime, formatRelative } from "@/lib/format"
import { cn } from "@/lib/utils"
import { useDocuments } from "../api"
import { DocRowActions } from "../components/DocRowActions"
import { UploadZone } from "../components/UploadZone"

export function DocumentsPage() {
  const project = useProjectContext()
  const isAdmin = project.role === "admin"
  const q = useDocuments(project.id)
  const empty = q.isSuccess && q.data.length === 0
  return (
    <section aria-labelledby="docs-h" className="space-y-4">
      <title>{`Tài liệu | ${project.name} | Marko`}</title>
      <h2 id="docs-h" className="text-lg font-medium">Tài liệu</h2>
      {/* Luôn ở đúng vị trí này: đổi nhánh sẽ remount và mất hàng đợi upload. */}
      {isAdmin && <UploadZone projectId={project.id} compact={!empty} />}
      {q.isPending ? (
        <LoadingState label="Đang tải tài liệu…">
          <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
        </LoadingState>
      ) : q.isError ? <QueryError error={q.error} onRetry={() => q.refetch()} />
        : empty ? (isAdmin ? null : <EmptyState title="Chưa có tài liệu nào" description="Admin chưa upload tài liệu nào. Khi có, tài liệu sẽ hiện ở đây." />)
        : (
          <ul aria-labelledby="docs-h" className="divide-y overflow-hidden rounded-xl border bg-card">
            {q.data.map((d) => (
              <li key={d.id} className="relative flex items-center gap-3 px-4 py-3 transition-colors hover:bg-accent/60 has-[a:active]:bg-accent sm:gap-4 sm:px-5">
                <span aria-hidden className="hidden size-10 shrink-0 items-center justify-center rounded-md border bg-secondary text-xs font-semibold text-muted-foreground sm:flex">
                  {d.format === "markdown" ? "MD" : "HTML"}
                </span>
                <div className="min-w-0 flex-1">
                  <Link to={`/p/${project.id}/d/${d.id}`} className="font-medium break-words outline-none after:absolute after:inset-0 focus-visible:after:ring-[3px] focus-visible:after:ring-ring focus-visible:after:ring-inset">{d.title}</Link>
                  <p className="text-sm text-muted-foreground tabular-nums">
                    <span className="sm:sr-only">{d.format === "markdown" ? "Markdown" : "HTML"} · </span>Version {d.latestVersion} · Cập nhật <time dateTime={d.updatedAt} title={formatDateTime(d.updatedAt)}>{formatRelative(d.updatedAt)}</time>
                    {d.updatedBy && <span className="max-sm:hidden"> · {d.updatedBy.name}</span>}
                  </p>
                </div>
                <span className={cn("inline-flex shrink-0 items-center gap-1.5 text-sm tabular-nums", d.openThreadCount > 0 ? "font-medium text-foreground" : "text-muted-foreground")}>
                  <MessageSquare className="size-4" aria-hidden /><span>{d.openThreadCount}<span className="max-sm:sr-only"> thread mở</span></span>
                </span>
                {isAdmin && <div className="relative z-10"><DocRowActions doc={d} /></div>}
              </li>
            ))}
          </ul>
        )}
    </section>
  )
}
