import { useEffect, useRef, useState, type ReactNode } from "react"
import { Link, ScrollRestoration, useLocation } from "react-router-dom"
import { ArrowUp, Menu, X } from "lucide-react"
import { Logo } from "@/app/AppShell"
import { Button } from "@/components/ui/button"
import { useMe } from "@/features/auth/api"
import { CONTACT_EMAIL, LegalLinks } from "./LegalLinks"

export const WRAP = "mx-auto w-full max-w-[1600px] px-4 sm:px-6 lg:px-12"

const SECTION_LINKS = [
  { to: "/#tinh-nang", label: "Tính năng" },
  { to: "/#quan-tri", label: "Dành cho quản trị viên" },
  { to: "/#du-lieu-google", label: "Dữ liệu Google" },
]

const linkCls = "inline-flex min-h-11 items-center rounded-sm underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"

/** Khung cho các trang xem được khi chưa đăng nhập. */
export function PublicLayout({ children }: { children: ReactNode }) {
  const me = useMe()
  const { pathname, hash, key } = useLocation()
  const [open, setOpen] = useState(false)
  const menuBtn = useRef<HTMLButtonElement>(null)
  // Chỉ hiện link trong trang chủ khi chưa đăng nhập: người đã đăng nhập thấy danh sách project ở "/".
  const showSections = me.data === null

  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.focus({ preventScroll: true })
    // key đổi mỗi lần bấm, nên bấm lại cùng một link vẫn chuyển focus.
  }, [key, hash])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      setOpen(false)
      menuBtn.current?.focus()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [open])

  return (
    <div className="flex min-h-dvh flex-col bg-muted/50">
      <Link to={`${pathname}#main`} className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:ring-2 focus:ring-ring">
        Bỏ qua tới nội dung chính
      </Link>
      <header className="sticky top-0 z-40 border-b bg-background">
        <div className={`${WRAP} flex h-14 items-center gap-6`}>
          <Logo />
          {showSections && (
            <nav aria-label="Trang chủ" className="hidden items-center gap-6 text-sm lg:flex">
              {SECTION_LINKS.map((l) => <Link key={l.to} to={l.to} className={linkCls}>{l.label}</Link>)}
            </nav>
          )}
          <div className="ml-auto flex items-center gap-2">
            <Button asChild variant="outline" className="h-11 rounded-full lg:h-10">
              {me.data ? <Link to="/">Vào project</Link> : <Link to="/login">Đăng nhập</Link>}
            </Button>
            {showSections && (
              <Button
                ref={menuBtn}
                variant="ghost"
                size="icon"
                className="size-11 lg:hidden"
                aria-expanded={open}
                aria-controls="menu-phone"
                aria-label={open ? "Đóng menu" : "Mở menu"}
                onClick={() => setOpen((o) => !o)}
              >
                {open ? <X aria-hidden /> : <Menu aria-hidden />}
              </Button>
            )}
          </div>
        </div>
        {showSections && open && (
          <nav id="menu-phone" aria-label="Trang chủ" className="border-t bg-background lg:hidden">
            <ul className={`${WRAP} py-2`}>
              {SECTION_LINKS.map((l) => (
                <li key={l.to}><Link to={l.to} className={`${linkCls} w-full`} onClick={() => setOpen(false)}>{l.label}</Link></li>
              ))}
            </ul>
          </nav>
        )}
      </header>
      <main id="main" tabIndex={-1} className="w-full flex-1 scroll-mt-20 outline-none">{children}</main>
      <div className={`${WRAP} flex justify-end py-6`}>
        <Button asChild variant="outline" className="h-11 rounded-full lg:h-10">
          <Link to={`${pathname}#main`}><ArrowUp aria-hidden />Về đầu trang</Link>
        </Button>
      </div>
      <footer className="border-t bg-muted">
        <div className={`${WRAP} py-10`}>
          <div className="grid gap-8 sm:grid-cols-3">
            {showSections && (
              <FooterCol title="Sản phẩm">
                {SECTION_LINKS.map((l) => <li key={l.to}><Link to={l.to} className={linkCls}>{l.label}</Link></li>)}
              </FooterCol>
            )}
            <FooterCol title="Tài khoản">
              <li>{me.data ? <Link to="/" className={linkCls}>Vào project</Link> : <Link to="/login" className={linkCls}>Đăng nhập</Link>}</li>
            </FooterCol>
            <FooterCol title="Hỗ trợ">
              <li><a href={`mailto:${CONTACT_EMAIL}`} className={linkCls}>Gửi email cho Marko</a></li>
            </FooterCol>
          </div>
          <div className="mt-8 border-t pt-4"><LegalLinks /></div>
        </div>
      </footer>
      <ScrollRestoration />
    </div>
  )
}

function FooterCol({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h2 className="text-sm font-semibold">{title}</h2>
      <ul className="mt-2 text-sm text-muted-foreground">{children}</ul>
    </div>
  )
}
