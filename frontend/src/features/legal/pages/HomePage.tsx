import type { ComponentType } from "react"
import { Link } from "react-router-dom"
import { BellRing, FileText, Highlighter, History, MailPlus, MessagesSquare, ShieldCheck, UserCog } from "lucide-react"
import { TextLink } from "@/components/TextLink"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { HeroScene } from "../components/HeroScene"
import { WRAP, PublicLayout } from "../components/PublicLayout"
import hero from "@/assets/home/hero.webp"
import heroPhone from "@/assets/home/hero-phone.webp"

type Feature = { title: string; body: string; icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }> }

const FEATURES: Feature[] = [
  { title: "Tài liệu dễ đọc", icon: FileText, body: "Upload file Markdown hoặc HTML. Marko hiển thị thành trang có mục lục." },
  { title: "Comment đúng chỗ", icon: Highlighter, body: "Bôi đen một đoạn để góp ý. Đoạn có thread đang mở được tô nền." },
  { title: "Trao đổi theo thread", icon: MessagesSquare, body: "Trả lời ngay dưới comment và đánh dấu đã resolve khi bàn xong." },
  { title: "Giữ lại version cũ", icon: History, body: "Upload bản mới mà không mất bản cũ. Comment vẫn bám theo đoạn văn nếu đoạn đó còn." },
]

const ADMIN: Feature[] = [
  { title: "Mời bằng email", icon: MailPlus, body: "Nhập email và chọn vai trò. Chỉ đúng email đó mới nhận được lời mời." },
  { title: "Hai vai trò rõ ràng", icon: UserCog, body: "Admin quản lý tài liệu và thành viên. Member đọc và comment." },
  { title: "Email khi cần biết", icon: BellRing, body: "Nhận email khi có người nhắc bạn, trả lời thread bạn tham gia hoặc comment tài liệu bạn upload. Tắt được theo từng project." },
  { title: "HTML được cách ly", icon: ShieldCheck, body: "File HTML chạy trong khung riêng, không đọc được cookie hay phiên đăng nhập Marko." },
]

const SECTION = "border-t py-14 lg:py-20"
const TARGET = "scroll-mt-6 outline-none"
const H2 = "text-[1.75rem] leading-tight font-medium tracking-[-0.01em] text-balance sm:text-4xl"

/** Lưới tính năng: mỗi mục có vạch mực phía trên. */
function FeatureGrid({ items, className }: { items: Feature[]; className?: string }) {
  return (
    <dl className={`mt-8 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4 ${className ?? ""}`}>
      {items.map(({ title, body, icon: Icon }) => (
        <div key={title} className="border-t-2 border-foreground pt-4">
          <dt className="font-medium"><Icon aria-hidden className="mb-3 size-5" />{title}</dt>
          <dd className="mt-1 text-sm leading-6 text-muted-foreground">{body}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Trang giới thiệu ở "/" cho người chưa đăng nhập. */
export function HomePage() {
  return (
    <PublicLayout>
      <title>Marko: đọc và góp ý tài liệu cùng nhóm</title>

      <section aria-labelledby="hero-title" className="overflow-x-clip">
        <div className={`${WRAP} grid items-center gap-4 pt-10 pb-12 lg:min-h-[min(calc(100svh-4.5rem),42rem)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-8 lg:py-8`}>
          <div>
            <h1 id="hero-title" className="text-[clamp(2.125rem,9.5vw,2.75rem)] leading-[1.18] font-medium tracking-[-0.02em] text-balance lg:text-5xl lg:leading-[1.18] xl:text-[3.75rem] xl:leading-[1.18]">
              Marko: đọc và <span className="marker whitespace-nowrap">góp ý</span> tài liệu cùng nhóm
            </h1>
            <p className="mt-6 max-w-[34rem] text-lg leading-8 text-muted-foreground">
              Marko là ứng dụng web giúp nhóm của bạn đọc tài liệu Markdown và HTML, rồi comment ngay trên từng đoạn văn.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild className="h-12 px-6 text-base"><Link to="/login">Bắt đầu với Marko</Link></Button>
              <Button asChild variant="ghost" className="h-12 px-6 text-base"><Link to="/#tinh-nang">Xem tính năng</Link></Button>
            </div>
          </div>
          <HeroScene className="-mx-4 aspect-[1.05] sm:mx-0 lg:-mr-8 xl:-mr-16" />
        </div>
      </section>

      <section id="comment" aria-labelledby="comment-title" className={`${SECTION} bg-secondary`}>
        <div className={WRAP}>
          <div className="grid gap-4 lg:grid-cols-2 lg:items-end lg:gap-16">
            <h2 id="comment-title" className={H2}>Nhắc đúng người, ngay trên đoạn văn</h2>
            <p className="max-w-[52ch] text-lg leading-8 text-muted-foreground">Gõ @ để nhắc đồng đội. Mỗi thread có link riêng, mở link là tới đúng đoạn đang bàn.</p>
          </div>
          <Card className="mt-8 overflow-hidden p-0 shadow-none">
            <picture>
              <source media="(max-width: 639px)" srcSet={heroPhone} width={780} height={872} />
              <img src={hero} width={1920} height={1200} loading="lazy" alt="Marko hiển thị một tài liệu Markdown, thread góp ý đang mở ở cột bên phải" className="block h-auto w-full" />
            </picture>
          </Card>
        </div>
      </section>

      <section id="tinh-nang" tabIndex={-1} aria-labelledby="tinh-nang-title" className={`${SECTION} ${TARGET}`}>
        <div className={WRAP}>
          <h2 id="tinh-nang-title" className={`${H2} max-w-2xl`}>Từ file thô đến góp ý rõ ràng</h2>
          <FeatureGrid items={FEATURES} />
        </div>
      </section>

      <section id="quan-tri" tabIndex={-1} aria-labelledby="quan-tri-title" className={`${SECTION} ${TARGET}`}>
        <div className={WRAP}>
          <h2 id="quan-tri-title" className={`${H2} max-w-2xl`}>Dành cho quản trị viên</h2>
          <FeatureGrid items={ADMIN} />
        </div>
      </section>

      <section id="du-lieu-google" tabIndex={-1} aria-labelledby="google-title" className={`${SECTION} ${TARGET}`}>
        <div className={`${WRAP} grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-16`}>
          <h2 id="google-title" className="text-2xl leading-snug font-medium">Khi bạn đăng nhập bằng Google</h2>
          <p className="max-w-[68ch] leading-7 text-muted-foreground">
            Marko chỉ nhận tên, địa chỉ email và ảnh đại diện để tạo tài khoản và cho đồng đội biết ai đang góp ý. Marko không truy cập Gmail, Drive hay danh bạ của bạn. Xem{" "}
            <TextLink className="text-foreground"><Link to="/privacy">Chính sách quyền riêng tư</Link></TextLink>.
          </p>
        </div>
      </section>

      <section aria-labelledby="cta-title" className="bg-primary py-16 text-primary-foreground lg:py-20">
        <div className={`${WRAP} flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between`}>
          <div>
            <h2 id="cta-title" className={H2}>Mời nhóm của bạn cùng đọc</h2>
            <p className="mt-3 text-lg text-white/80">Tạo project, upload tài liệu và gửi lời mời qua email</p>
          </div>
          <Button asChild className="h-12 shrink-0 bg-marker px-6 text-base text-foreground hover:bg-marker/90 focus-visible:ring-white/80"><Link to="/login">Bắt đầu với Marko</Link></Button>
        </div>
      </section>
    </PublicLayout>
  )
}
