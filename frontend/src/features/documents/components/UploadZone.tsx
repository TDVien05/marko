import { useRef, useState, type DragEvent } from "react"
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
import { uploadDocument, useInvalidateDocs } from "../api"
import { ACCEPT, MAX_FILES, uploadErrorText, validateFile, warningText } from "../upload"

type Item = { id: string; name: string; status: "queued" | "uploading" | "done" | "error"; progress: number; error?: string; warnings?: Warning[] }

export function UploadZone({ projectId, compact }: { projectId: string; compact: boolean }) {
  const [items, setItems] = useState<Item[]>([])
  const [over, setOver] = useState(false)
  const [notice, setNotice] = useState("")
  const input = useRef<HTMLInputElement>(null)
  const invalidate = useInvalidateDocs(projectId)

  const patchItem = (id: string, p: Partial<Item>) => setItems((cur) => cur.map((i) => (i.id === id ? { ...i, ...p } : i)))

  async function start(files: File[]) {
    setNotice(files.length > MAX_FILES ? `Chỉ nhận tối đa ${MAX_FILES} file mỗi lần. Đã bỏ ${files.length - MAX_FILES} file.` : "")
    const picked = files.slice(0, MAX_FILES)
    const batch = picked.map((f) => ({ file: f, item: { id: randomId(), name: f.name, status: "queued", progress: 0 } as Item }))
    setItems(batch.map((b) => b.item))
    for (const { file, item } of batch) {
      const invalid = validateFile(file)
      if (invalid) { patchItem(item.id, { status: "error", error: invalid }); continue }
      patchItem(item.id, { status: "uploading" })
      try {
        const r = await uploadDocument(projectId, file, (p) => patchItem(item.id, { progress: p }))
        patchItem(item.id, { status: "done", progress: 1, warnings: r.warnings })
      } catch (e) {
        patchItem(item.id, { status: "error", error: uploadErrorText(e) })
      }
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
        className={cn("flex-none rounded-xl border border-input/70 transition-colors", compact ? "gap-4 p-4 sm:flex-row sm:justify-between md:px-5 md:py-4" : "py-12", over && "border-primary bg-marker/25")}
      >
        <EmptyHeader className={cn("gap-1", compact && "sm:max-w-none sm:items-start sm:text-left")}>
          {!compact && <EmptyMedia variant="icon"><FileUp aria-hidden /></EmptyMedia>}
          <EmptyTitle className="text-base tracking-normal">Kéo thả file vào đây</EmptyTitle>
          <EmptyDescription>Markdown hoặc HTML, tối đa {MAX_FILES} file mỗi lần, mỗi file 2 MB</EmptyDescription>
        </EmptyHeader>
        <EmptyContent className={cn(compact && "sm:w-auto")}>
          <Button type="button" variant="outline" className="h-11 sm:h-9" disabled={busy} onClick={() => input.current?.click()}>Chọn file</Button>
        </EmptyContent>
        <Input ref={input} type="file" multiple accept={ACCEPT} className="hidden" tabIndex={-1} aria-label="Chọn file tài liệu"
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
                {i.warnings?.map((w) => (
                  <Alert key={w.code} role="status"><TriangleAlert aria-hidden /><AlertDescription>{warningText(w)}</AlertDescription></Alert>
                ))}
              </div>
            ))}
          </ItemGroup>
        </div>
      )}
    </div>
  )
}
