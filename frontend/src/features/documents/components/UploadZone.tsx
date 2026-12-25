import { useRef, useState, type DragEvent } from "react"
import { toast } from "sonner"
import { CircleAlert, CircleCheck, FileText, FileUp, TriangleAlert } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Item, ItemContent, ItemActions, ItemGroup, ItemMedia, ItemTitle, ItemDescription, ItemFooter } from "@/components/ui/item"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { cn } from "@/lib/utils"
import { randomId } from "@/lib/format"
import type { Warning } from "@/lib/types"
import { addImages, uploadDocument, useInvalidateDocs } from "../api"
import { ACCEPT, IMAGE_ACCEPT, MAX_FILES, MAX_IMAGES, imageKey, isImage, uploadErrorText, validateFile } from "../upload"
import { UploadWarnings } from "./UploadWarnings"

type Item = { id: string; name: string; status: "queued" | "uploading" | "done" | "error"; progress: number; error?: string; docId?: string; warnings?: Warning[] }

export function UploadZone({ projectId, compact }: { projectId: string; compact: boolean }) {
  const [items, setItems] = useState<Item[]>([])
  const [over, setOver] = useState(false)
  const [notice, setNotice] = useState("")
  const input = useRef<HTMLInputElement>(null)
  const invalidate = useInvalidateDocs(projectId)

  const patchItem = (id: string, p: Partial<Item>) => setItems((cur) => cur.map((i) => (i.id === id ? { ...i, ...p } : i)))

  async function start(all: File[]) {
    const images = all.filter(isImage)
    const files = all.filter((f) => !isImage(f))
    const notes: string[] = []
    if (files.length > MAX_FILES) notes.push(`Chỉ nhận tối đa ${MAX_FILES} file mỗi lần. Đã bỏ ${files.length - MAX_FILES} file.`)
    if (images.length > MAX_IMAGES) notes.push(`Chỉ nhận tối đa ${MAX_IMAGES} ảnh mỗi lần. Đã bỏ ${images.length - MAX_IMAGES} ảnh.`)
    if (!files.length) notes.push("Kéo kèm file .md hoặc .html, hoặc chọn Thêm ảnh ở menu của tài liệu.")
    const pickedImages = images.slice(0, MAX_IMAGES)
    const used = new Set<string>()
    const batch = files.slice(0, MAX_FILES).map((f) => ({ file: f, item: { id: randomId(), name: f.name, status: "queued", progress: 0 } as Item }))
    setItems(batch.map((b) => b.item))
    setNotice(notes.join(" "))
    for (const { file, item } of batch) {
      const invalid = validateFile(file)
      if (invalid) { patchItem(item.id, { status: "error", error: invalid }); continue }
      patchItem(item.id, { status: "uploading" })
      try {
        const r = await uploadDocument(projectId, file, (p) => patchItem(item.id, { progress: p }))
        let warnings = r.warnings
        const wanted = new Set(warnings.find((w) => w.code === "RELATIVE_IMAGES")?.names?.map(imageKey))
        const mine = pickedImages.filter((img) => wanted.has(imageKey(img.name)))
        mine.forEach((img) => used.add(imageKey(img.name)))
        if (mine.length) {
          const res = await addImages(r.document.id, mine)
          if (res.warnings) warnings = res.warnings
          if (res.errors.length) toast.error(res.errors.slice(0, 3).join(". "))
        }
        patchItem(item.id, { status: "done", progress: 1, docId: r.document.id, warnings })
      } catch (e) {
        patchItem(item.id, { status: "error", error: uploadErrorText(e) })
      }
    }
    if (batch.length) {
      const unused = pickedImages.filter((img) => !used.has(imageKey(img.name))).map((img) => img.name)
      if (unused.length) setNotice([...notes, `Ảnh không khớp tài liệu nào: ${unused.join(", ")}.`].join(" "))
    }
    invalidate()
  }

  const busy = items.some((i) => i.status === "queued" || i.status === "uploading")
  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    if (!busy && e.dataTransfer.files.length) void start(Array.from(e.dataTransfer.files))
  }
  const done = items.filter((i) => i.status === "done").length
  const failed = items.filter((i) => i.status === "error").length

  const statusBadge = (i: Item) => i.status === "queued" ? <Badge variant="outline">Đang chờ</Badge>
    : i.status === "uploading" ? <Badge variant="outline">{Math.round(i.progress * 100)}%</Badge>
    : i.status === "done" ? <Badge variant="secondary">Đã upload</Badge>
    : <Badge variant="destructive">Lỗi</Badge>

  return (
    <div className="flex flex-col gap-3">
      <Empty
        onDragOver={(e) => { e.preventDefault(); setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn("flex-none transition-colors", compact
          ? "flex-row items-center justify-between gap-3 rounded-lg border border-dashed border-input/70 px-4 py-2.5 text-left md:px-4 md:py-2.5"
          : "rounded-xl border border-input/70 py-12", over && "border-primary bg-accent")}
      >
        <EmptyHeader className={cn("gap-1", compact && "min-w-0 flex-1 max-w-none items-start text-left")}>
          {!compact && <EmptyMedia variant="icon"><FileUp aria-hidden /></EmptyMedia>}
          <EmptyTitle className={cn("tracking-normal", compact ? "text-sm" : "text-base")}>
            {compact ? <>
              <span className="pointer-coarse:hidden">Kéo thả file .md, .html vào đây</span>
              <span className="hidden pointer-coarse:inline">Thêm tài liệu .md hoặc .html</span>
            </> : "Chưa có tài liệu nào"}
          </EmptyTitle>
          <EmptyDescription className={cn(compact && "text-xs")}>
            {!compact && <>
              <span className="pointer-coarse:hidden">Kéo thả file Markdown hoặc HTML vào đây, hoặc chọn file. </span>
              <span className="hidden pointer-coarse:inline">Chọn file Markdown hoặc HTML để bắt đầu. </span>
            </>}
            Tối đa {MAX_FILES} file mỗi lần, mỗi file 2 MB. Chọn kèm ảnh nếu tài liệu có ảnh.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent className={cn(compact && "w-auto shrink-0")}>
          <Button type="button" variant={compact ? "outline" : "default"} className="h-11 sm:h-9" disabled={busy} onClick={() => input.current?.click()}>Chọn file</Button>
        </EmptyContent>
        <Input ref={input} type="file" multiple accept={`${ACCEPT},${IMAGE_ACCEPT}`} className="hidden" tabIndex={-1} aria-label="Chọn file tài liệu"
          onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ""; if (f.length) void start(f) }} />
      </Empty>
      {notice && <Alert role="status"><TriangleAlert aria-hidden /><AlertDescription>{notice}</AlertDescription></Alert>}
      {items.length > 0 && (
        <div>
          <p role="status" aria-live="polite" className="sr-only">
            {busy ? "Đang upload…" : `Upload xong: ${done} thành công, ${failed} lỗi`}
          </p>
          <ItemGroup className="gap-2">
            {items.map((i) => (
              <div key={i.id} role="listitem" className="flex flex-col gap-1">
                <Item variant="outline" size="sm">
                  <ItemMedia variant="icon">
                    {i.status === "done" ? <CircleCheck aria-hidden /> : i.status === "error" ? <CircleAlert className="text-destructive" aria-hidden /> : <FileText aria-hidden />}
                  </ItemMedia>
                  <ItemContent className="min-w-0">
                    <ItemTitle className="max-w-full"><span className="truncate">{i.name}</span></ItemTitle>
                    {i.error && <ItemDescription className="text-destructive">{i.error}</ItemDescription>}
                  </ItemContent>
                  <ItemActions>{statusBadge(i)}</ItemActions>
                  {i.status === "uploading" && <ItemFooter><Progress value={i.progress * 100} aria-label={`Tiến độ upload ${i.name}`} /></ItemFooter>}
                </Item>
                {i.docId && i.warnings && (
                  <UploadWarnings docId={i.docId} warnings={i.warnings} onChange={(w) => patchItem(i.id, { warnings: w })} />
                )}
              </div>
            ))}
          </ItemGroup>
        </div>
      )}
    </div>
  )
}
