import { useEffect, useState } from "react"
import { Link, NavLink, Outlet, useLocation, useMatch } from "react-router-dom"
import { FileText, Folder, FolderOpen, LayoutGrid, RotateCw, Settings, Users, type LucideIcon } from "lucide-react"
import { SkipLink } from "@/components/SkipLink"
import { Button } from "@/components/ui/button"
import { Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarMenuSkeleton, SidebarMenuSub, SidebarProvider, SidebarTrigger, useSidebar } from "@/components/ui/sidebar"
import { UserMenu } from "@/components/UserMenu"
import { NotificationBell } from "@/features/notifications/components/NotificationBell"
import { useProjects } from "@/features/projects/api"
import type { Project } from "@/lib/types"

/** Logo là tên sản phẩm được tô bút dạ. Sidebar thu gọn thì chỉ còn chữ M. */
export function Logo() {
  return (
    <Button asChild variant="link" className="h-11 min-w-11 px-1 text-lg font-semibold text-foreground hover:no-underline">
      <Link to="/" aria-label="Marko"><span className="marker">M<span className="group-data-[collapsible=icon]:hidden">arko</span></span></Link>
    </Button>
  )
}

function NavItem({ to, icon: Icon, label }: { to: string; icon: LucideIcon; label: string }) {
  const active = useMatch(to) !== null
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={active} tooltip={label}>
        <NavLink to={to} end><Icon aria-hidden /><span>{label}</span></NavLink>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

/** Project đang mở có thêm mục con. Khi thu gọn, chỉ project đang mở còn lại vì các icon thư mục giống hệt nhau. */
function ProjectItem({ project, open }: { project: Project; open: boolean }) {
  const to = `/p/${project.id}`
  return (
    <SidebarMenuItem className={open ? undefined : "group-data-[collapsible=icon]:hidden"}>
      <SidebarMenuButton asChild tooltip={project.name} className={open ? "font-medium" : undefined}>
        <NavLink to={to} aria-current="true">{open ? <FolderOpen aria-hidden /> : <Folder aria-hidden />}<span>{project.name}</span></NavLink>
      </SidebarMenuButton>
      {open && (
        <SidebarMenuSub className="mt-1 mr-0 ml-5.5 pr-0 group-data-[collapsible=icon]:mx-0 group-data-[collapsible=icon]:flex group-data-[collapsible=icon]:translate-x-0 group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:px-0">
          <NavItem to={to} icon={FileText} label="Tài liệu" />
          <NavItem to={`${to}/members`} icon={Users} label="Thành viên" />
          <NavItem to={`${to}/settings`} icon={Settings} label="Cài đặt" />
        </SidebarMenuSub>
      )}
    </SidebarMenuItem>
  )
}

function AppSidebar() {
  const q = useProjects()
  const openId = useMatch("/p/:projectId/*")?.params.projectId
  const { isMobile, setOpenMobile } = useSidebar()
  const { key } = useLocation()
  // Chọn một mục trong Sheet thì đóng Sheet, kể cả khi mục đó là trang đang mở.
  useEffect(() => setOpenMobile(false), [key, setOpenMobile])
  // API sắp theo lần sửa gần nhất, nên xếp lại theo tên để mục không nhảy khi có người comment.
  const projects = q.data ? [...q.data].sort((a, b) => a.name.localeCompare(b.name, "vi")) : []
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="h-14 shrink-0 flex-row items-center justify-between border-b">
        <Logo />
        {isMobile && <SidebarTrigger />}
      </SidebarHeader>
      <SidebarContent className="group-data-[collapsible=icon]:overflow-y-auto">
        <nav aria-label="Danh sách project">
          <SidebarGroup>
            <SidebarMenu><NavItem to="/" icon={LayoutGrid} label="Tất cả project" /></SidebarMenu>
          </SidebarGroup>
          <SidebarGroup className="pt-0">
            {q.data?.length !== 0 && <SidebarGroupLabel className="px-3.5">Project</SidebarGroupLabel>}
            <SidebarMenu>
              {q.isPending && [0, 1, 2].map((i) => <li key={i}><SidebarMenuSkeleton showIcon /></li>)}
              {q.isError && !q.data && (
                <SidebarMenuItem>
                  <SidebarMenuButton tooltip="Tải lại danh sách project" onClick={() => q.refetch()}><RotateCw aria-hidden /><span>Không tải được. Thử lại</span></SidebarMenuButton>
                </SidebarMenuItem>
              )}
              {projects.map((p) => <ProjectItem key={p.id} project={p} open={p.id === openId} />)}
            </SidebarMenu>
          </SidebarGroup>
        </nav>
      </SidebarContent>
      <SidebarFooter className="border-t">
        <UserMenu />
      </SidebarFooter>
    </Sidebar>
  )
}

const COLLAPSED_KEY = "marko:sidebar-collapsed"
const readOpen = () => {
  try { return localStorage.getItem(COLLAPSED_KEY) !== "1" } catch { return true }
}

export function AppShell() {
  const [open, setOpen] = useState(readOpen)
  const changeOpen = (v: boolean) => {
    setOpen(v)
    try { localStorage.setItem(COLLAPSED_KEY, v ? "0" : "1") } catch { /* bỏ qua */ }
  }
  return (
    <SidebarProvider open={open} onOpenChange={changeOpen}>
      <SkipLink><a href="#main">Bỏ qua tới nội dung</a></SkipLink>
      <AppSidebar />
      <div className="flex min-h-dvh min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-1 border-b px-2 lg:px-4">
          <SidebarTrigger />
          <div className="lg:hidden"><Logo /></div>
          <div className="ml-auto"><NotificationBell /></div>
        </header>
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 outline-none lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </SidebarProvider>
  )
}
