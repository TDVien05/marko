import { useEffect, useRef, useState, type ReactNode } from "react"
import { Link, ScrollRestoration, useLocation } from "react-router-dom"
import { ArrowUp, Menu, X } from "lucide-react"
import { Logo } from "@/app/AppShell"
import { SkipLink } from "@/components/SkipLink"
import { Button } from "@/components/ui/button"
import { NavigationMenu, NavigationMenuItem, NavigationMenuLink, NavigationMenuList } from "@/components/ui/navigation-menu"
import { Separator } from "@/components/ui/separator"
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { useMe } from "@/features/auth/api"
import { CONTACT_EMAIL, LegalLinks } from "./LegalLinks"

export const WRAP = "mx-auto w-full max-w-[1280px] px-4 sm:px-6 lg:px-8"

const SECTION_LINKS = [
  { to: "/#tinh-nang", label: "Tính năng" },
  { to: "/#quan-tri", label: "Dành cho quản trị viên" },
  { to: "/#du-lieu-google", label: "Dữ liệu Google" },
]

const FOOTER_LINK = "h-auto min-h-11 justify-start px-0 font-normal text-muted-foreground hover:text-foreground"
const NAV_LINK = "h-11 flex-row items-center px-3 text-muted-foreground"

/** Khung cho các trang xem được khi chưa đăng nhập. */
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
      <SkipLink><Link to={`${pathname}#main`}>Bỏ qua tới nội dung chính</Link></SkipLink>
      <header>
        <div className={`${WRAP} flex h-18 items-center gap-4 lg:gap-6`}>
          <Logo />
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
            <Button asChild variant="outline" className="h-11 px-5">
              {account}
            </Button>
            {showSections && (
              <Sheet open={open} onOpenChange={setOpen}>
                <SheetTrigger asChild>
                  <Button variant="ghost" size="icon" className="size-11 lg:hidden" aria-label="Mở menu">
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
                    <SheetTitle className="px-3 text-lg font-medium">Menu</SheetTitle>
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
      <main id="main" tabIndex={-1} className="w-full flex-1 scroll-mt-18 outline-none">{children}</main>
      <footer className="border-t">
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
          <Separator className="mt-8" />
          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <LegalLinks />
            <Button asChild variant="ghost" className="h-11 px-3 font-normal text-muted-foreground">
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
      <h2 className="text-sm font-medium">{title}</h2>
      <ul className="mt-2 text-sm">{children}</ul>
    </div>
  )
}
