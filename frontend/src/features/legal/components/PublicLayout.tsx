import { useEffect, useRef, useState, type ReactNode } from "react"
import { Link, ScrollRestoration, useLocation } from "react-router-dom"
import { ArrowUp, Menu, X } from "lucide-react"
import { Logo } from "@/app/AppShell"
import { Button } from "@/components/ui/button"
import { NavigationMenu, NavigationMenuItem, NavigationMenuLink, NavigationMenuList } from "@/components/ui/navigation-menu"
import { Separator } from "@/components/ui/separator"
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { useMe } from "@/features/auth/api"
import { CONTACT_EMAIL, LegalLinks } from "./LegalLinks"

export const WRAP = "mx-auto w-full max-w-[1600px] px-4 sm:px-6 lg:px-12"

const SECTION_LINKS = [
  { to: "/#tinh-nang", label: "Tính năng" },
  { to: "/#quan-tri", label: "Dành cho quản trị viên" },
  { to: "/#du-lieu-google", label: "Dữ liệu Google" },
]

const FOOTER_LINK = "h-auto min-h-11 justify-start px-0 font-normal text-[#C9DCF0] hover:text-white focus-visible:ring-white/80"
const NAV_LINK = "h-11 flex-row items-center rounded-full px-4 font-medium text-white hover:bg-white/10 hover:text-white focus:bg-white/10 focus:text-white focus-visible:ring-white/80"

/** Khung cho các trang xem được khi chưa đăng nhập. Phần đầu trang (hero hoặc dải gradient) nằm dưới header trong suốt. */
export function PublicLayout({ children }: { children: ReactNode }) {
  const me = useMe()
  const { pathname, hash, key } = useLocation()
  const [open, setOpen] = useState(false)
  // Radix trả focus về nút mở menu khi đóng; nếu đóng vì bấm link thì focus phải sang mục đích.
  const linkClicked = useRef(false)
  // Chỉ hiện link trong trang chủ khi chưa đăng nhập: người đã đăng nhập thấy danh sách project ở "/".
  const showSections = me.data === null

  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.focus({ preventScroll: true })
    // key đổi mỗi lần bấm, nên bấm lại cùng một link vẫn chuyển focus.
  }, [key, hash])

  const account = me.data ? <Link to="/">Vào project</Link> : <Link to="/login">Đăng nhập</Link>

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <Link to={`${pathname}#main`} className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:ring-2 focus:ring-ring">
        Bỏ qua tới nội dung chính
      </Link>
      <header className="absolute inset-x-0 top-0 z-20">
        <div className={`${WRAP} flex h-20 items-center gap-4 lg:gap-6`}>
          <Logo light />
          {showSections && (
            <NavigationMenu viewport={false} aria-label="Trang chủ" className="hidden lg:flex">
              <NavigationMenuList>
                {SECTION_LINKS.map((l) => (
                  <NavigationMenuItem key={l.to}>
                    <NavigationMenuLink asChild className={NAV_LINK}><Link to={l.to}>{l.label}</Link></NavigationMenuLink>
                  </NavigationMenuItem>
                ))}
              </NavigationMenuList>
            </NavigationMenu>
          )}
          <div className="ml-auto flex items-center gap-2">
            <Button asChild className="h-11 rounded-full border border-white/40 bg-white/15 px-6 font-semibold text-white hover:bg-white/25 focus-visible:ring-white/80 lg:rounded-lg lg:border-transparent lg:bg-brand-navy lg:hover:bg-brand-navy/90">
              {account}
            </Button>
            {showSections && (
              <Sheet open={open} onOpenChange={setOpen}>
                <SheetTrigger asChild>
                  <Button variant="ghost" size="icon" className="size-11 text-white hover:bg-white/10 hover:text-white focus-visible:ring-white/80 lg:hidden" aria-label="Mở menu">
                    <Menu aria-hidden />
                  </Button>
                </SheetTrigger>
                <SheetContent
                  side="right"
                  showCloseButton={false}
                  className="w-4/5 max-w-xs gap-0 p-4"
                  onCloseAutoFocus={(e) => {
                    if (!linkClicked.current) return
                    linkClicked.current = false
                    e.preventDefault()
                    const target = document.getElementById(window.location.hash.slice(1))
                    target?.scrollIntoView()
                    target?.focus({ preventScroll: true })
                  }}
                >
                  <div className="flex items-center justify-between">
                    <SheetTitle className="font-heading text-lg">Menu</SheetTitle>
                    <SheetClose asChild>
                      <Button variant="ghost" size="icon" className="size-11" aria-label="Đóng menu"><X aria-hidden /></Button>
                    </SheetClose>
                  </div>
                  <SheetDescription className="sr-only">Các mục trên trang chủ</SheetDescription>
                  <nav id="menu-phone" aria-label="Trang chủ" className="mt-4">
                    <ul>
                      {SECTION_LINKS.map((l) => (
                        <li key={l.to}>
                          <Button asChild variant="ghost" className="h-12 w-full justify-start px-3 text-base">
                            <Link to={l.to} onClick={() => { linkClicked.current = true; setOpen(false) }}>{l.label}</Link>
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </nav>
                </SheetContent>
              </Sheet>
            )}
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="w-full flex-1 outline-none">{children}</main>
      <footer className="bg-brand-ink text-[#C9DCF0]">
        <div className={`${WRAP} pt-12 pb-6`}>
          <div className="grid gap-8 sm:grid-cols-3">
            {showSections && (
              <FooterCol title="Sản phẩm">
                {SECTION_LINKS.map((l) => <li key={l.to}><Button asChild variant="link" className={FOOTER_LINK}><Link to={l.to}>{l.label}</Link></Button></li>)}
              </FooterCol>
            )}
            <FooterCol title="Tài khoản">
              <li><Button asChild variant="link" className={FOOTER_LINK}>{account}</Button></li>
            </FooterCol>
            <FooterCol title="Hỗ trợ">
              <li><Button asChild variant="link" className={FOOTER_LINK}><a href={`mailto:${CONTACT_EMAIL}`}>Gửi email cho Marko</a></Button></li>
            </FooterCol>
          </div>
          <Separator className="mt-8 bg-white/15" />
          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <LegalLinks light />
            <Button asChild variant="outline" className="h-11 rounded-full border-white/40 bg-transparent px-5 text-white hover:bg-white/10 hover:text-white focus-visible:ring-white/80">
              <Link to={`${pathname}#main`}><ArrowUp aria-hidden />Về đầu trang</Link>
            </Button>
          </div>
        </div>
      </footer>
      <ScrollRestoration />
    </div>
  )
}

function FooterCol({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h2 className="font-heading text-sm font-semibold text-white">{title}</h2>
      <ul className="mt-2 text-sm">{children}</ul>
    </div>
  )
}
