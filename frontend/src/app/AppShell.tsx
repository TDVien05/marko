import { Link, NavLink, Outlet } from "react-router-dom"
import { FolderOpen, LayoutGrid } from "lucide-react"
import { SkipLink } from "@/components/SkipLink"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { UserMenu } from "@/components/UserMenu"
import { NotificationBell } from "@/features/notifications/components/NotificationBell"
import { useProjects } from "@/features/projects/api"
import { cn } from "@/lib/utils"

/** Logo là tên sản phẩm được tô bút dạ. */
export function Logo() {
  return (
    <Button asChild variant="link" className="h-11 px-1 text-lg font-semibold text-foreground hover:no-underline">
      <Link to="/"><span className="marker">Marko</span></Link>
    </Button>
  )
}

const navItem = ({ isActive }: { isActive: boolean }) => cn(
  "flex min-h-10 items-start gap-2.5 rounded-md px-3 py-2 text-sm text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:min-h-11 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0",
  isActive && "bg-secondary font-medium text-foreground",
)

function ProjectNav() {
  const q = useProjects()
  // API sắp theo lần sửa gần nhất, nên xếp lại theo tên để mục không nhảy khi có người comment.
  const projects = q.data ? [...q.data].sort((a, b) => a.name.localeCompare(b.name, "vi")) : []
  return (
    <nav aria-label="Danh sách project" className="min-h-0 flex-1 overflow-y-auto p-3">
      <ul className="flex flex-col gap-0.5">
        <li><NavLink to="/" end className={navItem}><LayoutGrid aria-hidden />Tất cả project</NavLink></li>
        {q.isPending && [0, 1, 2].map((i) => <li key={i}><Skeleton className="h-9" /></li>)}
        {projects.length > 0 && <li role="presentation" className="my-2 border-t" />}
        {projects.map((p) => (
          <li key={p.id}>
            <NavLink to={`/p/${p.id}`} aria-current="true" className={navItem}>
              <FolderOpen aria-hidden /><span className="line-clamp-2 break-words">{p.name}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

export function AppShell() {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <SkipLink><a href="#main">Bỏ qua tới nội dung</a></SkipLink>
      <aside className="sticky top-0 hidden h-dvh flex-col border-r lg:flex">
        <div className="flex h-14 shrink-0 items-center border-b px-4"><Logo /></div>
        <ProjectNav />
      </aside>
      <div className="flex min-h-dvh min-w-0 flex-col">
        <header className="border-b">
          <div className="flex h-14 items-center px-4 lg:px-8">
            <div className="lg:hidden"><Logo /></div>
            <div className="ml-auto flex items-center gap-1"><NotificationBell /><UserMenu /></div>
          </div>
        </header>
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 outline-none lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
