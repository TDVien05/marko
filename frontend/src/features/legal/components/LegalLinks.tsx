import { Link } from "react-router-dom"
import { Button } from "@/components/ui/button"
import { TextLink } from "@/components/TextLink"
import { cn } from "@/lib/utils"

export const CONTACT_EMAIL = "vientruongdoan@gmail.com"

export function ContactLink() {
  return <TextLink><a href={`mailto:${CONTACT_EMAIL}`} className="break-all">{CONTACT_EMAIL}</a></TextLink>
}

/** `light`: dùng trên nền tối (chân trang). */
export function LegalLinks({ light }: { light?: boolean }) {
  const cls = cn("h-auto min-h-11 px-0 font-normal underline sm:min-h-8", light ? "text-[#C9DCF0] hover:text-white focus-visible:ring-white/80" : "text-muted-foreground hover:text-foreground")
  return (
    <nav aria-label="Thông tin pháp lý" className="flex flex-wrap gap-x-6 max-sm:justify-center">
      <Button asChild variant="link" className={cls}><Link to="/privacy">Chính sách quyền riêng tư</Link></Button>
      <Button asChild variant="link" className={cls}><Link to="/terms">Điều khoản sử dụng</Link></Button>
    </nav>
  )
}
