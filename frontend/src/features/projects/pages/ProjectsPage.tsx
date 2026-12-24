import { Link } from "react-router-dom"
import { ChevronRight, FolderKanban, FolderPlus, Plus } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { EmptyState, LoadingState, QueryError } from "@/components/states"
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
        <h1 className="text-2xl font-semibold tracking-tight">Project</h1>
        {q.data && q.data.length > 0 && create}
      </div>
      <div className="mt-6">
        {q.isPending ? <LoadingState label="Đang tải danh sách project…" />
          : q.isError ? <QueryError error={q.error} onRetry={() => q.refetch()} />
          : q.data.length === 0 ? (
            <EmptyState title="Bạn chưa có project nào" description="Tạo project đầu tiên, upload tài liệu rồi mời người cùng đọc và góp ý. Nếu bạn được mời, hãy mở link trong email." action={
              <CreateProjectDialog><Button><FolderPlus aria-hidden /> Tạo project</Button></CreateProjectDialog>
            } />
          ) : (
            <ItemGroup className="gap-2">
              {q.data.map((p) => (
                <div key={p.id} role="listitem">
                  <Item asChild variant="outline" className="min-h-11 hover:bg-accent/50">
                    <Link to={`/p/${p.id}`}>
                      <ItemMedia variant="icon"><FolderKanban aria-hidden /></ItemMedia>
                      <ItemContent>
                        <ItemTitle className="flex-wrap">
                          {p.name}
                          <Badge variant={p.role === "admin" ? "default" : "secondary"}>{p.role === "admin" ? "Admin" : "Member"}</Badge>
                        </ItemTitle>
                        {p.description && <ItemDescription>{p.description}</ItemDescription>}
                        <span className="text-xs text-muted-foreground">
                          {p.documentCount} tài liệu · {p.memberCount} thành viên · Cập nhật {formatRelative(p.updatedAt)}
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
