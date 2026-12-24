import { Link } from "react-router-dom"
import { Button } from "@/components/ui/button"
import { TextLink } from "@/components/TextLink"

export const CONTACT_EMAIL = "vientruongdoan@gmail.com"

export function ContactLink() {
  return <TextLink><a href={`mailto:${CONTACT_EMAIL}`} className="break-all">{CONTACT_EMAIL}</a></TextLink>
}

export function LegalLinks() {
  const cls = "h-auto min-h-11 px-0 font-normal text-muted-foreground underline hover:text-foreground sm:min-h-8"
  return (
    <nav aria-label="Thông tin pháp lý" className="flex flex-wrap gap-x-6 max-sm:justify-center">
      <Button asChild variant="link" className={cls}><Link to="/privacy">Chính sách quyền riêng tư</Link></Button>
      <Button asChild variant="link" className={cls}><Link to="/terms">Điều khoản sử dụng</Link></Button>
    </nav>
  )
}
