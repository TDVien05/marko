import { Link, NavLink, Outlet, useMatch, useParams } from "react-router-dom"
import { LoadingState, QueryError } from "@/components/states"
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { Badge } from "@/components/ui/badge"
import { NavigationMenu, NavigationMenuItem, NavigationMenuLink, NavigationMenuList, navigationMenuTriggerStyle } from "@/components/ui/navigation-menu"
import { cn } from "@/lib/utils"
import type { Project } from "@/lib/types"
import { useProject } from "../api"

export type ProjectContext = { project: Project }

export function ProjectLayout() {
  const { projectId = "" } = useParams()
  const q = useProject(projectId)
  if (q.isPending) return <LoadingState label="Đang tải project…" />
  if (q.isError) return <QueryError error={q.error} onRetry={() => q.refetch()} notFound={{ title: "Không tìm thấy project", description: "Project không tồn tại hoặc bạn không phải thành viên.", backLabel: "Về danh sách project" }} />
  const p = q.data
  const tabs = [
    { to: `/p/${p.id}`, label: "Tài liệu", end: true },
    { to: `/p/${p.id}/members`, label: "Thành viên", end: false },
    { to: `/p/${p.id}/settings`, label: "Cài đặt", end: false },
  ]
  return (
    <>
      <title>{`${p.name} | Marko`}</title>
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem><BreadcrumbLink asChild><Link to="/">Project</Link></BreadcrumbLink></BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem><BreadcrumbPage>{p.name}</BreadcrumbPage></BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight break-words">{p.name}</h1>
        <Badge variant={p.role === "admin" ? "default" : "secondary"}>{p.role === "admin" ? "Admin" : "Member"}</Badge>
      </div>
      {p.description && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{p.description}</p>}
      <NavigationMenu viewport={false} aria-label="Project" className="mt-4 max-w-full justify-start border-b">
        <NavigationMenuList className="justify-start">
          {tabs.map((t) => <ProjectNavItem key={t.to} {...t} />)}
        </NavigationMenuList>
      </NavigationMenu>
      <div className="mt-6"><Outlet context={{ project: p } satisfies ProjectContext} /></div>
    </>
  )
}

function ProjectNavItem({ to, label, end }: { to: string; label: string; end: boolean }) {
  const active = useMatch({ path: to, end }) !== null
  return (
    <NavigationMenuItem>
      <NavigationMenuLink asChild active={active}
        className={cn(navigationMenuTriggerStyle(), "-mb-px h-11 rounded-b-none border-b-2 border-transparent bg-transparent px-3 text-muted-foreground sm:h-9 data-[active]:border-primary data-[active]:font-semibold data-[active]:text-foreground")}>
        <NavLink to={to} end={end}>{label}</NavLink>
      </NavigationMenuLink>
    </NavigationMenuItem>
  )
}
