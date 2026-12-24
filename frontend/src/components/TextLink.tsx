import type { ComponentProps } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/** Link nằm giữa đoạn văn: thừa hưởng cỡ chữ và màu của đoạn đó. Truyền một thẻ <a> hoặc <Link> làm con. */
export function TextLink({ className, ...props }: Omit<ComponentProps<typeof Button>, "variant" | "asChild">) {
  return <Button variant="link" asChild className={cn("inline h-auto p-0 text-[length:1em] font-normal whitespace-normal text-current underline", className)} {...props} />
}
