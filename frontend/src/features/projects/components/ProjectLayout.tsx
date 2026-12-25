import { Link, Outlet, useParams } from "react-router-dom"
import { LoadingState, QueryError } from "@/components/states"
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import type { Project } from "@/lib/types"
import { useProject } from "../api"

export type ProjectContext = { project: Project }

export function ProjectLayout() {
  const { projectId = "" } = useParams()
  const q = useProject(projectId)
  if (q.isPending) return (
    <LoadingState label="Đang tải project…">
      <Skeleton className="h-9 w-2/3 max-w-sm" />
      <Skeleton className="mt-6 h-48" />
    </LoadingState>
  )
  if (q.isError) return <QueryError error={q.error} onRetry={() => q.refetch()} notFound={{ title: "Không tìm thấy project", description: "Project không tồn tại hoặc bạn không phải thành viên.", backLabel: "Về danh sách project" }} />
  const p = q.data
  return (
    <>
      <title>{`${p.name} | Marko`}</title>
      <Breadcrumb className="lg:hidden">
        <BreadcrumbList>
          <BreadcrumbItem><BreadcrumbLink asChild><Link to="/" className="inline-flex items-center pointer-coarse:min-h-11">Project</Link></BreadcrumbLink></BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem><BreadcrumbPage>{p.name}</BreadcrumbPage></BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <div className="mt-1 flex flex-wrap items-center gap-3 lg:mt-0">
        <h1 className="text-2xl leading-8 font-medium break-words sm:text-[1.75rem] sm:leading-9">{p.name}</h1>
        <Badge variant="outline">{p.role === "admin" ? "Admin" : "Member"}</Badge>
      </div>
      {p.description && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{p.description}</p>}
      <div className="mt-6"><Outlet context={{ project: p } satisfies ProjectContext} /></div>
    </>
  )
}
