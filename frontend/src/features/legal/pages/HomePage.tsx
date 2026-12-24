import { Link } from "react-router-dom"
import { Bell, FileText, Highlighter, History, MailPlus, MessagesSquare, ShieldCheck, Users, type LucideIcon } from "lucide-react"
import { TextLink } from "@/components/TextLink"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { HeroArt, Rings } from "../components/BrandArt"
import { WRAP, PublicLayout } from "../components/PublicLayout"
import hero from "@/assets/home/hero.webp"
import heroPhone from "@/assets/home/hero-phone.webp"

type Feature = { icon: LucideIcon; title: string; body: string }

const FEATURES: Feature[] = [
  { icon: FileText, title: "Tài liệu dễ đọc", body: "Upload file Markdown hoặc HTML. Marko hiển thị thành trang có mục lục." },
  { icon: Highlighter, title: "Comment đúng chỗ", body: "Bôi đen một đoạn để góp ý. Đoạn có thread đang mở được tô nền." },
  { icon: MessagesSquare, title: "Trao đổi theo thread", body: "Trả lời ngay dưới comment và đánh dấu đã resolve khi bàn xong." },
  { icon: History, title: "Giữ lại version cũ", body: "Upload bản mới mà không mất bản cũ. Comment vẫn bám theo đoạn văn nếu đoạn đó còn." },
]

const ADMIN: Feature[] = [
  { icon: MailPlus, title: "Mời bằng email", body: "Nhập email và chọn vai trò. Chỉ đúng email đó mới nhận được lời mời." },
  { icon: Users, title: "Hai vai trò rõ ràng", body: "Admin quản lý tài liệu và thành viên. Member đọc và comment." },
  { icon: Bell, title: "Email khi cần biết", body: "Nhận email khi có người nhắc bạn, trả lời thread bạn tham gia hoặc comment tài liệu bạn upload. Tắt được theo từng project." },
  { icon: ShieldCheck, title: "HTML được cách ly", body: "File HTML chạy trong khung riêng, không đọc được cookie hay phiên đăng nhập Marko." },
]

const SECTION = "py-20 lg:py-28"
const TARGET = "scroll-mt-6 outline-none"
const H2 = "font-heading text-3xl font-bold tracking-tight text-brand-navy text-balance sm:text-4xl"
const ICON_BADGE = "size-12 shrink-0 rounded-2xl bg-linear-to-br from-brand-blue to-brand-sky text-white [&>svg]:size-6"

/** Trang giới thiệu ở "/" cho người chưa đăng nhập. */
export function HomePage() {
  return (
    <PublicLayout>
      <title>Marko: đọc và góp ý tài liệu cùng nhóm</title>

      <section
        aria-labelledby="hero-title"
        className="brand-mesh relative isolate flex min-h-[clamp(640px,100svh,1080px)] flex-col justify-center overflow-hidden pt-28 pb-60 sm:pb-80 lg:min-h-[clamp(720px,100svh,1080px)] lg:pb-40"
      >
        <HeroArt />
        <div className={WRAP}>
          <div className="max-w-xl lg:max-w-[28rem] xl:max-w-[35.5rem] 2xl:max-w-[42.5rem]">
            <p className="text-sm font-medium text-white sm:text-base">Đọc và góp ý tài liệu Markdown, HTML</p>
            <h1
              id="hero-title"
              className="mt-3 font-heading text-[clamp(1.75rem,8.6vw,2.75rem)] leading-[1.2] font-extrabold tracking-[-0.02em] lg:text-[2.625rem] xl:text-[3.25rem] 2xl:text-[3.75rem]"
            >
              <span className="block text-brand-cyan">Marko: đọc và góp ý</span>{" "}
              <span className="block text-[#F2FBFF]">tài liệu cùng nhóm</span>
            </h1>
            <p className="mt-5 text-base leading-8 text-[#E3F1FC] sm:text-lg">
              Marko là ứng dụng web giúp nhóm của bạn đọc tài liệu Markdown và HTML, rồi comment ngay trên từng đoạn văn.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild variant="outline" className="h-12 rounded-full border-white/70 bg-transparent px-7 text-base text-white hover:bg-white/10 hover:text-white focus-visible:ring-white/80">
                <Link to="/#tinh-nang">Xem tính năng</Link>
              </Button>
              <Button asChild className="h-12 rounded-lg bg-[#E8F7FC] px-7 text-base text-brand-navy hover:bg-white focus-visible:ring-white/80">
                <Link to="/login">Bắt đầu với Marko</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      <section id="tinh-nang" tabIndex={-1} aria-labelledby="tinh-nang-title" className={`${SECTION} ${TARGET}`}>
        <div className={WRAP}>
          <h2 id="tinh-nang-title" className={H2}>Từ file thô đến góp ý rõ ràng</h2>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 sm:gap-6 xl:grid-cols-4">
            {FEATURES.map(({ icon: Icon, title, body }) => (
              <Card key={title} className="gap-2 rounded-2xl">
                <CardHeader>
                  <Badge className={ICON_BADGE}><Icon aria-hidden /></Badge>
                  <CardTitle role="heading" aria-level={3} className="mt-4 font-heading text-lg leading-snug font-bold tracking-tight">{title}</CardTitle>
                </CardHeader>
                <CardContent className="leading-7 text-slate-600">{body}</CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      <section id="comment" aria-labelledby="comment-title" className="pb-20 lg:pb-28">
        <div className={WRAP}>
          <Card className="block rounded-[2rem] border-0 shadow-none bg-linear-to-br from-[#DDF3FA] via-[#EAF4FD] to-[#C9E4F7] p-3 sm:p-8 lg:p-14">
            <div className="mx-auto max-w-3xl text-center">
              <h2 id="comment-title" className={H2}>Nhắc đúng người, ngay trên đoạn văn</h2>
              <p className="mt-4 text-lg leading-8 text-slate-600">Gõ @ để nhắc đồng đội. Mỗi thread có link riêng, mở link là tới đúng đoạn đang bàn.</p>
            </div>
            <Card className="mx-auto mt-8 max-w-[1200px] overflow-hidden p-0 shadow-2xl lg:mt-12">
              <picture>
                <source media="(max-width: 639px)" srcSet={heroPhone} width={780} height={872} />
                <img src={hero} width={1920} height={1200} loading="lazy" alt="Marko hiển thị một tài liệu Markdown, thread góp ý đang mở ở cột bên phải" className="block h-auto w-full" />
              </picture>
            </Card>
          </Card>
        </div>
      </section>

      <section id="quan-tri" tabIndex={-1} aria-labelledby="quan-tri-title" className={`bg-brand-mist ${SECTION} ${TARGET}`}>
        <div className={WRAP}>
          <h2 id="quan-tri-title" className={H2}>Dành cho quản trị viên</h2>
          <ItemGroup className="mt-10 gap-4 md:grid md:grid-cols-2 md:gap-6">
            {ADMIN.map(({ icon: Icon, title, body }) => (
              <Item key={title} role="listitem" variant="outline" className="items-start gap-5 rounded-2xl bg-background p-6">
                <ItemMedia><Badge className={ICON_BADGE}><Icon aria-hidden /></Badge></ItemMedia>
                <ItemContent className="gap-2">
                  <ItemTitle className="font-heading text-lg font-bold tracking-tight">{title}</ItemTitle>
                  <ItemDescription className="line-clamp-none text-base leading-7 text-pretty text-slate-600">{body}</ItemDescription>
                </ItemContent>
              </Item>
            ))}
          </ItemGroup>
        </div>
      </section>

      <section id="du-lieu-google" tabIndex={-1} aria-labelledby="google-title" className={`${SECTION} ${TARGET}`}>
        <div className={WRAP}>
          <Card className="gap-3 rounded-3xl py-6 sm:p-8">
            <CardHeader><CardTitle role="heading" aria-level={2} id="google-title" className="font-heading text-2xl leading-snug font-bold tracking-tight text-brand-navy">Khi bạn đăng nhập bằng Google</CardTitle></CardHeader>
            <CardContent className="max-w-[68ch] leading-7 text-slate-600">
              Marko chỉ nhận tên, địa chỉ email và ảnh đại diện để tạo tài khoản và cho đồng đội biết ai đang góp ý. Marko không truy cập Gmail, Drive hay danh bạ của bạn. Xem{" "}
              <TextLink className="text-foreground"><Link to="/privacy">Chính sách quyền riêng tư</Link></TextLink>.
            </CardContent>
          </Card>
        </div>
      </section>

      <section aria-labelledby="cta-title" className="pb-20 lg:pb-28">
        <div className={WRAP}>
          <Card className="brand-band block border-0 shadow-none relative isolate overflow-hidden rounded-[2rem] px-6 py-14 sm:px-12 lg:py-20">
            <Rings className="absolute right-8 -bottom-10 -z-10 hidden w-96 opacity-90 lg:block" />
            <div className="max-w-xl">
              <h2 id="cta-title" className="font-heading text-3xl font-bold tracking-tight text-white sm:text-4xl">Mời nhóm của bạn cùng đọc</h2>
              <p className="mt-3 text-lg text-white">Tạo project, upload tài liệu và gửi lời mời qua email.</p>
              <Button asChild className="mt-8 h-12 rounded-lg bg-[#E8F7FC] px-7 text-base text-brand-navy hover:bg-white focus-visible:ring-white/80">
                <Link to="/login">Bắt đầu với Marko</Link>
              </Button>
            </div>
          </Card>
        </div>
      </section>
    </PublicLayout>
  )
}
