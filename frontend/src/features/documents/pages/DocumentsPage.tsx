import { Link } from "react-router-dom"
import { MessageSquare } from "lucide-react"
import { Hint } from "@/components/Hint"
import { TextLink } from "@/components/TextLink"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { EmptyState, LoadingState, QueryError } from "@/components/states"
import { useProjectContext } from "@/features/projects/useProjectContext"
import { formatRelative, formatDateTime } from "@/lib/format"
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
    <div className="space-y-8">
      <title>{`Tài liệu | ${project.name} | Marko`}</title>
      {isAdmin && <UploadZone projectId={project.id} compact={!empty} />}
      <section aria-labelledby="docs-h">
        <h2 id="docs-h" className="mb-2 text-lg font-medium">Tài liệu</h2>
        {q.isPending ? <LoadingState label="Đang tải tài liệu…" />
          : q.isError ? <QueryError error={q.error} onRetry={() => q.refetch()} />
          : empty ? (
            <EmptyState title="Chưa có tài liệu nào"
              description={isAdmin ? "Kéo thả file Markdown hoặc HTML vào khung phía trên để bắt đầu." : "Admin chưa upload tài liệu nào. Khi có, tài liệu sẽ hiện ở đây."} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tên</TableHead>
                  <TableHead className="w-24">Thread mở</TableHead>
                  <TableHead className="hidden md:table-cell">Cập nhật</TableHead>
                  {isAdmin && <TableHead className="w-12"><span className="sr-only">Hành động</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {q.data.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell className="w-full py-3 whitespace-normal md:w-auto">
                      <TextLink className="font-medium break-words no-underline hover:underline focus-visible:underline"><Link to={`/p/${project.id}/d/${d.id}`}>{d.title}</Link></TextLink>
                      <p className="mt-1 text-sm text-muted-foreground tabular-nums">
                        {d.format === "markdown" ? "Markdown" : "HTML"} · Version {d.latestVersion}<span className="md:hidden"> · {formatRelative(d.updatedAt)}</span>
                      </p>
                    </TableCell>
                    <TableCell>
                      <Hint text="Số thread đang mở"><span className="inline-flex items-center gap-2 tabular-nums">
                        <MessageSquare className="size-4 text-muted-foreground" aria-hidden /><span className={cn(d.openThreadCount > 0 && "marker font-medium")}>{d.openThreadCount}</span>
                        <span className="sr-only"> thread đang mở</span>
                      </span></Hint>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">
                      <Hint text={formatDateTime(d.updatedAt)}><time dateTime={d.updatedAt}>{formatRelative(d.updatedAt)}</time></Hint>
                      {d.updatedBy ? ` · ${d.updatedBy.name}` : ""}
                    </TableCell>
                    {isAdmin && <TableCell><DocRowActions doc={d} /></TableCell>}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
      </section>
    </div>
  )
}
