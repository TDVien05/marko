import { useRef, useState } from "react"
import { ImagePlus, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import type { Warning } from "@/lib/types"
import { addImages } from "../api"
import { IMAGE_ACCEPT, MAX_IMAGES, warningText } from "../upload"

/** Nút chọn nhiều ảnh rồi upload vào tài liệu. Lỗi từng ảnh hiện ở toast. */
export function AddImagesButton({ docId, onDone, label = "Thêm ảnh", variant = "outline" }: {
  docId: string; onDone: (warnings: Warning[]) => void; label?: string; variant?: "outline" | "default"
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  async function pick(files: File[]) {
    setBusy(true)
    const r = await addImages(docId, files.slice(0, MAX_IMAGES))
    setBusy(false)
    if (r.errors.length) toast.error(r.errors.slice(0, 3).join(". ") + (r.errors.length > 3 ? ` và ${r.errors.length - 3} lỗi khác` : ""))
    if (r.warnings) {
      toast.success(`Đã lưu ${files.slice(0, MAX_IMAGES).length - r.errors.length} ảnh`)
      onDone(r.warnings)
    }
  }
  return (
    <>
      <Button type="button" variant={variant} className="h-11 sm:h-9" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <Spinner /> : <ImagePlus aria-hidden />} {label}
      </Button>
      <Input ref={input} type="file" multiple accept={IMAGE_ACCEPT} className="hidden" tabIndex={-1} aria-label="Chọn ảnh"
        onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ""; if (f.length) void pick(f) }} />
    </>
  )
}

/** Không truyền onChange thì không có nút "Thêm ảnh" (nơi dùng đã có nút riêng). */
export function UploadWarnings({ docId, warnings, onChange }: { docId: string; warnings: Warning[]; onChange?: (w: Warning[]) => void }) {
  return warnings.map((w) => (
    <Alert key={w.code} role="status">
      <TriangleAlert aria-hidden />
      <AlertDescription className="flex flex-col items-start gap-2">
        {warningText(w)}
        {w.code === "RELATIVE_IMAGES" && onChange && <AddImagesButton docId={docId} onDone={onChange} />}
      </AlertDescription>
    </Alert>
  ))
}
