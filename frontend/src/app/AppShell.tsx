import { Link, Outlet } from "react-router-dom"
import { SkipLink } from "@/components/SkipLink"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { UserMenu } from "@/components/UserMenu"
import { NotificationBell } from "@/features/notifications/components/NotificationBell"

/** Logo là tên sản phẩm được tô bút dạ. */
export function Logo() {
  return (
    <Button asChild variant="link" className="h-11 px-1 text-lg font-semibold text-foreground hover:no-underline">
      <Link to="/"><span className="marker">Marko</span></Link>
    </Button>
  )
}

export function AppShell() {
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink><a href="#main">Bỏ qua tới nội dung</a></SkipLink>
      <header>
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between px-4">
          <Logo />
          <div className="flex items-center gap-1"><NotificationBell /><UserMenu /></div>
        </div>
        <Separator />
      </header>
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 outline-none">
        <Outlet />
      </main>
    </div>
  )
}
