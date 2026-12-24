import type { ReactNode } from "react"
import { Link, ScrollRestoration } from "react-router-dom"
import { Logo } from "@/app/AppShell"
import { Button } from "@/components/ui/button"
import { useMe } from "@/features/auth/api"
import { LegalLinks } from "./LegalLinks"

/** Khung cho các trang xem được khi chưa đăng nhập. */
export function PublicLayout({ children }: { children: ReactNode }) {
  const me = useMe()
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between px-4">
          <Logo />
          <Button asChild variant="outline" className="h-11 sm:h-9">
            {me.data ? <Link to="/">Vào project</Link> : <Link to="/login">Đăng nhập</Link>}
          </Button>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 py-10">{children}</main>
      <footer className="border-t">
        <div className="mx-auto w-full max-w-5xl px-4 py-4"><LegalLinks /></div>
      </footer>
      <ScrollRestoration />
    </div>
  )
}
