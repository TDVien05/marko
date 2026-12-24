import { Link } from "react-router-dom"
import { ChevronRight, FolderPlus, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from "@/components/ui/item"
import { EmptyState, LoadingState, QueryError } from "@/components/states"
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
        {q.isPending ? <LoadingState label="Đang tải danh sách project…" />
          : q.isError ? <QueryError error={q.error} onRetry={() => q.refetch()} />
          : q.data.length === 0 ? (
            <EmptyState title="Bạn chưa có project nào" description="Tạo project đầu tiên, upload tài liệu rồi mời người cùng đọc và góp ý. Lời mời gửi tới email của bạn sẽ hiện ngay phía trên." action={
              <CreateProjectDialog><Button><FolderPlus aria-hidden /> Tạo project</Button></CreateProjectDialog>
            } />
          ) : (
            <ItemGroup className="divide-y rounded-xl border bg-card">
              {q.data.map((p) => (
                <div key={p.id} role="listitem" className="group/row">
                  <Item asChild className="rounded-none border-0 px-5 group-first/row:rounded-t-xl group-last/row:rounded-b-xl hover:bg-accent/60">
                    <Link to={`/p/${p.id}`}>
                      <ItemContent>
                        <ItemTitle className="text-base">{p.name}</ItemTitle>
                        {p.description && <ItemDescription>{p.description}</ItemDescription>}
                        <span className="text-sm text-muted-foreground tabular-nums">
                          {p.role === "admin" ? "Admin" : "Member"} · {p.documentCount} tài liệu · {p.memberCount} thành viên · Cập nhật {formatRelative(p.updatedAt)}
                        </span>
                      </ItemContent>
                      <ItemActions><ChevronRight className="size-4 text-muted-foreground" aria-hidden /></ItemActions>
                    </Link>
                  </Item>
                </div>
              ))}
            </ItemGroup>
          )}
      </div>
    </>
  )
}
