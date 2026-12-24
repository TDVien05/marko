import { Link } from "react-router-dom"

const cls = "inline-flex min-h-11 items-center rounded-sm underline underline-offset-4 hover:text-foreground sm:min-h-6"

export function LegalLinks() {
  return (
    <nav aria-label="Thông tin pháp lý" className="flex flex-wrap gap-x-6 text-sm text-muted-foreground">
      <Link to="/privacy" className={cls}>Chính sách quyền riêng tư</Link>
      <Link to="/terms" className={cls}>Điều khoản sử dụng</Link>
    </nav>
  )
}
