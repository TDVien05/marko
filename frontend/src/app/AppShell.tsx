import { Link, Outlet } from "react-router-dom"
import { UserMenu } from "@/components/UserMenu"

export function Logo() {
  return (
    <Link to="/" className="flex min-h-11 items-center gap-2 rounded-md font-semibold tracking-tight focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
      <span aria-hidden className="grid size-7 place-items-center rounded-md bg-primary text-sm text-primary-foreground">M</span>
      Marko
    </Link>
  )
}

export function AppShell() {
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:ring-2 focus:ring-ring">
        Bỏ qua tới nội dung
      </a>
      <header className="border-b">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between px-4">
          <Logo />
          <UserMenu />
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 outline-none">
        <Outlet />
      </main>
    </div>
  )
}
