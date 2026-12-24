import { Link } from "react-router-dom"
import { ChevronRight, FileText, ShieldCheck, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { WRAP, PublicLayout } from "../components/PublicLayout"
import hero from "@/assets/home/hero.webp"
import heroPhone from "@/assets/home/hero-phone.webp"
import banner from "@/assets/home/banner.webp"
import docImg from "@/assets/home/feature-doc.webp"
import commentImg from "@/assets/home/feature-comment.webp"
import threadImg from "@/assets/home/feature-thread.webp"
import versionImg from "@/assets/home/feature-version.webp"
import inviteImg from "@/assets/home/admin-invite.webp"
import rolesImg from "@/assets/home/admin-roles.webp"
import notifyImg from "@/assets/home/admin-notify.webp"
import htmlImg from "@/assets/home/admin-html.webp"

type Feature = { img: string; alt: string; title: string; body: string; link: string; to: string }
const IMG = { width: 800, height: 600 }

const FEATURES: Feature[] = [
  { img: docImg, alt: "Tài liệu Markdown hiển thị cùng mục lục bên trái", title: "Tài liệu dễ đọc", body: "Upload file Markdown hoặc HTML. Marko hiển thị thành trang có mục lục.", link: "Upload tài liệu", to: "/login" },
  { img: commentImg, alt: "Một đoạn văn được tô nền vì đang có thread mở", title: "Comment đúng chỗ", body: "Bôi đen một đoạn để góp ý. Đoạn có thread đang mở được tô nền.", link: "Xem cách comment", to: "/#comment" },
  { img: threadImg, alt: "Thread có comment và câu trả lời của hai thành viên", title: "Trao đổi theo thread", body: "Trả lời ngay dưới comment và đánh dấu đã resolve khi bàn xong.", link: "Bắt đầu trao đổi", to: "/login" },
  { img: versionImg, alt: "Menu chọn version của một tài liệu", title: "Giữ lại version cũ", body: "Upload bản mới mà không mất bản cũ. Comment vẫn bám theo đoạn văn nếu đoạn đó còn.", link: "Xem quyền quản trị", to: "/#quan-tri" },
]

const ADMIN: Feature[] = [
  { img: inviteImg, alt: "Hộp mời thành viên bằng email và chọn vai trò", title: "Mời bằng email", body: "Nhập email và chọn vai trò. Chỉ đúng email đó mới nhận được lời mời.", link: "Tạo project", to: "/login" },
  { img: rolesImg, alt: "Danh sách thành viên với vai trò Admin và Member", title: "Hai vai trò rõ ràng", body: "Admin quản lý tài liệu và thành viên. Member đọc và comment.", link: "Mời nhóm của bạn", to: "/login" },
  { img: notifyImg, alt: "Công tắc bật email thông báo của một project", title: "Email khi cần biết", body: "Nhận email khi có người nhắc bạn, trả lời thread bạn tham gia hoặc comment tài liệu bạn upload. Tắt được theo từng project.", link: "Email chứa gì", to: "/privacy" },
  { img: htmlImg, alt: "Báo cáo HTML có bảng và biểu đồ hiển thị trong khung riêng", title: "HTML được cách ly", body: "File HTML chạy trong khung riêng, không đọc được cookie hay phiên đăng nhập Marko.", link: "Đọc về quyền riêng tư", to: "/privacy" },
]

const QUICK = [
  { icon: FileText, label: "Xem tính năng", to: "/#tinh-nang" },
  { icon: Users, label: "Quản lý project", to: "/#quan-tri" },
  { icon: ShieldCheck, label: "Marko dùng dữ liệu Google thế nào", to: "/#du-lieu-google" },
]

const GAP = "mt-12 sm:mt-16 lg:mt-20"
const TARGET = "scroll-mt-20 outline-none"
const BTN = "h-11 rounded-full px-6 lg:h-10"

function FeatureCard({ f, heading: H }: { f: Feature; heading: "h2" | "h3" }) {
  return (
    <Card className="gap-0 overflow-hidden rounded-2xl py-0">
      <img src={f.img} alt={f.alt} {...IMG} loading="lazy" className="aspect-[4/3] w-full border-b object-cover" />
      <div className="flex flex-1 flex-col p-5">
        <H className="text-lg font-semibold tracking-tight">{f.title}</H>
        <p className="mt-2 flex-1 leading-7 text-muted-foreground">{f.body}</p>
        <Link to={f.to} className="mt-3 -mb-2 inline-flex min-h-11 items-center gap-1 self-start rounded-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
          {f.link}<ChevronRight aria-hidden className="size-4" />
        </Link>
      </div>
    </Card>
  )
}

/** Trang giới thiệu ở "/" cho người chưa đăng nhập. */
export function HomePage() {
  return (
    <PublicLayout>
      <title>Marko: đọc và góp ý tài liệu cùng nhóm</title>
      <div className={`${WRAP} pt-4 pb-4 sm:pt-6`}>
        <section aria-labelledby="hero-title" className="relative flex flex-col overflow-hidden rounded-3xl bg-primary/10 xl:block xl:h-[480px] 2xl:h-[560px]">
          <picture>
            <source media="(max-width: 639px)" srcSet={heroPhone} width={780} height={872} />
            <img
              src={hero} width={1920} height={1200} alt="Marko hiển thị một tài liệu Markdown, thread góp ý đang mở ở cột bên phải"
              fetchPriority="high"
              className="aspect-[4/3] w-full object-cover object-top sm:aspect-video xl:absolute xl:inset-y-0 xl:right-0 xl:aspect-auto xl:h-full xl:w-[68%] xl:object-left-top"
            />
          </picture>
          <div className="m-3 rounded-2xl bg-background p-6 sm:m-4 sm:p-8 xl:absolute xl:top-1/2 xl:left-8 xl:m-0 xl:w-[calc(32%-1.5rem)] xl:-translate-y-1/2 xl:shadow-lg">
            <h1 id="hero-title" className="text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl 2xl:text-5xl">Marko: đọc và góp&nbsp;ý tài&nbsp;liệu cùng nhóm</h1>
            <p className="mt-4 text-lg leading-8 text-muted-foreground">
              Marko là ứng dụng web giúp nhóm của bạn đọc tài liệu Markdown và HTML, rồi comment ngay trên từng đoạn văn.
            </p>
            <Button asChild className={`mt-6 ${BTN}`}><Link to="/login">Bắt đầu với Marko</Link></Button>
          </div>
        </section>

        <ul className="mt-6 grid gap-3 sm:grid-cols-3 sm:gap-4">
          {QUICK.map(({ icon: Icon, label, to }) => (
            <li key={to}>
              <Link to={to} className="flex h-full min-h-14 items-center gap-3 rounded-2xl border bg-background px-5 py-3 font-medium hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
                <Icon aria-hidden className="size-6 shrink-0 text-primary" />
                <span className="flex-1">{label}</span>
                <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>

        <section id="tinh-nang" tabIndex={-1} aria-label="Tính năng" className={`${GAP} ${TARGET}`}>
          <div className="grid gap-4 sm:grid-cols-2 sm:gap-6 xl:grid-cols-4">
            {FEATURES.map((f) => <FeatureCard key={f.title} f={f} heading="h2" />)}
          </div>
        </section>

        <section id="comment" tabIndex={-1} className={`${GAP} ${TARGET} grid overflow-hidden rounded-3xl bg-primary/10 lg:grid-cols-2`}>
          <div className="flex flex-col items-start justify-center p-6 sm:p-10 lg:p-14">
            <h2 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">Nhắc đúng người, ngay trên đoạn văn</h2>
            <p className="mt-4 max-w-[48ch] text-lg leading-8 text-muted-foreground">
              Gõ @ để nhắc đồng đội. Mỗi thread có link riêng, mở link là tới đúng đoạn đang bàn.
            </p>
            <Button asChild className={`mt-6 ${BTN}`}><Link to="/login">Thử với tài liệu của bạn</Link></Button>
          </div>
          <img src={banner} alt="Ô viết comment với danh sách gợi ý khi gõ @ để nhắc đồng đội" width={1440} height={960} loading="lazy" className="order-first aspect-[3/2] w-full object-cover lg:order-last lg:h-full" />
        </section>

        <section id="quan-tri" tabIndex={-1} aria-labelledby="quan-tri-title" className={`${GAP} ${TARGET}`}>
          <h2 id="quan-tri-title" className="text-2xl font-semibold tracking-tight sm:text-3xl">Dành cho quản trị viên</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 sm:gap-6 xl:grid-cols-4">
            {ADMIN.map((f) => <FeatureCard key={f.title} f={f} heading="h3" />)}
          </div>
        </section>

        <section id="du-lieu-google" tabIndex={-1} className={`${GAP} ${TARGET} rounded-3xl bg-background p-6 sm:p-10`}>
          <h2 className="text-2xl font-semibold tracking-tight">Khi bạn đăng nhập bằng Google</h2>
          <p className="mt-3 max-w-[68ch] leading-7 text-muted-foreground">
            Marko chỉ nhận tên, địa chỉ email và ảnh đại diện để tạo tài khoản và cho đồng đội biết ai đang góp ý. Marko không truy cập Gmail, Drive hay danh bạ của bạn. Xem{" "}
            <Link to="/privacy" className="text-foreground underline underline-offset-4">Chính sách quyền riêng tư</Link>.
          </p>
        </section>
      </div>
    </PublicLayout>
  )
}
