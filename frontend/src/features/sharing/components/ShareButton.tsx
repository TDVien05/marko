import { useState } from "react"
import { Share2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { DocDetail } from "@/lib/types"
import { ShareDialog } from "./ShareDialog"

export function ShareButton({ doc }: { doc: DocDetail }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="outline" className="h-11 shrink-0 max-sm:min-w-11 max-sm:px-0 sm:h-9" aria-label="Chia sẻ" onClick={() => setOpen(true)}>
        <Share2 aria-hidden /><span className="max-sm:sr-only">Chia sẻ</span>
      </Button>
      {open && <ShareDialog doc={doc} onClose={() => setOpen(false)} />}
    </>
  )
}
