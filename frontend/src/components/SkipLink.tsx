import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"

/** Link bỏ qua phần đầu trang, chỉ hiện khi nhận focus. Truyền một thẻ <a> hoặc <Link> làm con. */
export function SkipLink({ children }: { children: ReactNode }) {
  return <Button asChild variant="outline" className="fixed top-2 left-2 z-50 -translate-y-20 focus:translate-y-0">{children}</Button>
}
