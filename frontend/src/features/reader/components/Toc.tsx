import { Button } from "@/components/ui/button"
import type { HeadingInfo } from "@/viewer/protocol"
import { cn } from "@/lib/utils"

export function Toc({ headings, activeId, onJump, className }: { headings: HeadingInfo[]; activeId: string | null; onJump: (id: string) => void; className?: string }) {
  return (
    <nav aria-label="Mục lục" className={className}>
      <ul className="flex flex-col gap-0.5">
        {headings.map((h) => {
          const active = h.id === activeId
          return (
            <li key={h.id}>
              <Button type="button" variant="ghost" onClick={() => onJump(h.id)} aria-current={active ? "location" : undefined}
                style={{ paddingLeft: `${0.5 + (h.level - 1) * 0.75}rem` }}
                className={cn(
                  "h-auto min-h-11 w-full justify-start rounded-sm border-l-2 py-1.5 pr-2 text-left font-normal break-words whitespace-normal text-muted-foreground lg:min-h-9",
                  active ? "border-primary bg-accent font-medium text-foreground" : "border-transparent",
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
