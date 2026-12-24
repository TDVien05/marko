import { Link } from "react-router-dom"
import { Button } from "@/components/ui/button"
import { PublicLayout } from "../components/PublicLayout"

const FEATURES = [
  { title: "Tài liệu dễ đọc", body: "Upload file Markdown hoặc HTML. Marko hiển thị thành trang tài liệu có mục lục và giữ lại các version cũ." },
  { title: "Comment đúng chỗ", body: "Bôi đen một đoạn để góp ý, trả lời theo thread, nhắc tên đồng đội và đánh dấu đã xong." },
  { title: "Chỉ người được mời", body: "Mỗi project là riêng tư. Quản trị viên mời thành viên bằng email, người ngoài không xem được." },
]

/** Trang giới thiệu ở "/" cho người chưa đăng nhập. */
export function HomePage() {
  return (
    <PublicLayout>
      <title>Marko: đọc và góp ý tài liệu cùng nhóm</title>
      <section className="max-w-[60ch] py-6">
        <h1 className="text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl">Marko: đọc và góp&nbsp;ý tài&nbsp;liệu cùng nhóm</h1>
        <p className="mt-4 text-lg leading-8 text-muted-foreground">
          Marko là ứng dụng web giúp nhóm của bạn đọc tài liệu Markdown và HTML, rồi comment ngay trên từng đoạn văn.
        </p>
        <Button asChild className="mt-6 h-11"><Link to="/login">Bắt đầu với Marko</Link></Button>
      </section>
      <ul className="mt-6 grid gap-8 border-t pt-8 sm:grid-cols-3">
        {FEATURES.map((f) => (
          <li key={f.title}>
            <h2 className="font-semibold">{f.title}</h2>
            <p className="mt-2 leading-7 text-muted-foreground">{f.body}</p>
          </li>
        ))}
      </ul>
      <section className="mt-10 border-t pt-8">
        <h2 className="font-semibold">Khi bạn đăng nhập bằng Google</h2>
        <p className="mt-2 max-w-[68ch] leading-7 text-muted-foreground">
          Marko chỉ nhận tên, địa chỉ email và ảnh đại diện để tạo tài khoản và cho đồng đội biết ai đang góp ý. Marko không truy cập Gmail, Drive hay danh bạ của bạn. Xem{" "}
          <Link to="/privacy" className="text-foreground underline underline-offset-4">Chính sách quyền riêng tư</Link>.
        </p>
      </section>
    </PublicLayout>
  )
}
