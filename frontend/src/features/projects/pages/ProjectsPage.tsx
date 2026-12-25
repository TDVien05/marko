import { Link } from "react-router-dom"
import { FileText, FolderPlus, Plus, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState, LoadingState, QueryError } from "@/components/states"
import { SharedWithMe } from "@/features/sharing/components/SharedWithMe"
import { MyInvitations } from "@/features/invitations/components/MyInvitations"
import { formatRelative } from "@/lib/format"
import { CreateProjectDialog } from "../components/CreateProjectDialog"
import { useProjects } from "../api"

export function ProjectsPage() {
  const q = useProjects()
  const create = (
    <CreateProjectDialog>
      <Button><Plus aria-hidden /> Tạo project</Button>
    </CreateProjectDialog>
  )
  return (
    <>
      <title>Project | Marko</title>
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-[1.75rem] leading-9 font-medium">Project</h1>
        {q.data && q.data.length > 0 && create}
      </div>
      <MyInvitations />
      <div className="mt-6">
        {q.isPending ? (
          <LoadingState label="Đang tải danh sách project…">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2].map((i) => <Skeleton key={i} className="h-40 rounded-xl" />)}
            </div>
          </LoadingState>
        )
          : q.isError ? <QueryError error={q.error} onRetry={() => q.refetch()} />
          : q.data.length === 0 ? (
            <EmptyState title="Bạn chưa có project nào" description="Tạo project đầu tiên, upload tài liệu rồi mời người cùng đọc và góp ý. Lời mời gửi tới email của bạn sẽ hiện ngay phía trên." action={
              <CreateProjectDialog><Button><FolderPlus aria-hidden /> Tạo project</Button></CreateProjectDialog>
            } />
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {q.data.map((p) => (
                <li key={p.id}>
                  <Link to={`/p/${p.id}`} className="group flex h-full flex-col gap-3 rounded-xl border bg-card p-5 outline-none transition-colors hover:border-input focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 active:bg-accent">
                    <span className="flex items-start justify-between gap-3">
                      <span className="line-clamp-2 text-base font-medium break-words">{p.name}</span>
                      <Badge variant="outline">{p.role === "admin" ? "Admin" : "Member"}</Badge>
                    </span>
                    {p.description && <span className="line-clamp-2 text-sm text-muted-foreground">{p.description}</span>}
                    <span className="mt-auto flex flex-col gap-1 pt-2 text-sm text-muted-foreground tabular-nums">
                      <span className="flex flex-wrap gap-x-4 gap-y-1">
                        <span className="inline-flex items-center gap-1.5"><FileText aria-hidden className="size-4" />{p.documentCount} tài liệu</span>
                        <span className="inline-flex items-center gap-1.5"><Users aria-hidden className="size-4" />{p.memberCount} thành viên</span>
                      </span>
                      <span className="text-xs">Cập nhật {formatRelative(p.updatedAt)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
      </div>
      <SharedWithMe />
    </>
  )
}
