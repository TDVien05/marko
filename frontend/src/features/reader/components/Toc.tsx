import { Button } from "@/components/ui/button"
import type { HeadingInfo } from "@/viewer/protocol"
import { cn } from "@/lib/utils"

export function Toc({ headings, activeId, onJump, className }: { headings: HeadingInfo[]; activeId: string | null; onJump: (id: string) => void; className?: string }) {
  // H1 duy nhất ở đầu là tên tài liệu, đã có trên thanh trên và ngay đầu trang.
  const list = headings[0]?.level === 1 && !headings.some((h, i) => i > 0 && h.level === 1) ? headings.slice(1) : headings
  const top = Math.min(...list.map((h) => h.level))
  return (
    <nav aria-label="Mục lục" className={className}>
      <ul className="flex flex-col">
        {list.map((h) => {
          const active = h.id === activeId
          return (
            <li key={h.id}>
              <Button type="button" variant="ghost" onClick={() => onJump(h.id)} aria-current={active ? "location" : undefined}
                style={{ paddingLeft: `${0.5 + (h.level - top) * 0.75}rem` }}
                className={cn(
                  "h-auto min-h-11 w-full justify-start rounded-md py-1 pr-2 text-left leading-5 font-normal break-words whitespace-normal text-muted-foreground lg:min-h-7",
                  active && "bg-marker/50 font-medium text-foreground hover:bg-marker/60",
                )}>
                {h.text}
              </Button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
