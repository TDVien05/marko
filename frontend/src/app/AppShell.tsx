import { Link, Outlet } from "react-router-dom"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { UserMenu } from "@/components/UserMenu"
import { cn } from "@/lib/utils"

/** `light`: chữ trắng, dùng trên nền gradient của trang công khai. */
export function Logo({ light }: { light?: boolean }) {
  return (
    <Button asChild variant="link" className={cn("h-11 gap-2 px-0 font-heading font-bold tracking-tight hover:no-underline", light ? "text-xl text-white focus-visible:ring-white/80" : "text-base text-foreground")}>
      <Link to="/">
        <span aria-hidden className={cn("grid size-7 place-items-center rounded-md text-sm", light ? "bg-white/15 text-white ring-1 ring-white/50" : "bg-primary text-primary-foreground")}>M</span>
        Marko
      </Link>
    </Button>
  )
}

export function AppShell() {
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:ring-2 focus:ring-ring">
        Bỏ qua tới nội dung
      </a>
      <header>
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between px-4">
          <Logo />
          <UserMenu />
        </div>
        <Separator />
      </header>
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 outline-none">
        <Outlet />
      </main>
    </div>
  )
}
