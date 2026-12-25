import { useRef, useState, type FormEvent } from "react"
import { FilePlus2, ImagePlus, MoreHorizontal, Pencil, Trash2 } from "lucide-react"
import { useQuery } from "@tanstack/react-query"
import { toast } from "sonner"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Spinner } from "@/components/ui/spinner"
import { errorMessage } from "@/lib/api"
import type { Doc, Warning } from "@/lib/types"
import { addImages, getWarnings, uploadVersion, useDeleteDocument, useInvalidateDocs, useRenameDocument } from "../api"
import { ACCEPT, IMAGE_ACCEPT, MAX_IMAGES, uploadErrorText, validateFile } from "../upload"
import { AddImagesButton, UploadWarnings } from "./UploadWarnings"

type Which = null | "rename" | "version" | "images" | "delete"

/** children: mục thêm vào đầu menu. */
export function DocRowActions({ doc, canDelete = true, onImagesChanged, children }: { doc: Doc; canDelete?: boolean; onImagesChanged?: () => void; children?: React.ReactNode }) {
  const [which, setWhich] = useState<Which>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const restore = (e: Event) => { e.preventDefault(); trigger.current?.focus() }
  const close = () => setWhich(null)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button ref={trigger} variant="ghost" size="icon" className="size-11 sm:size-9" aria-label={`Hành động cho ${doc.title}`}><MoreHorizontal aria-hidden /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {children}
          <DropdownMenuItem onSelect={() => setWhich("rename")}><Pencil aria-hidden /> Đổi tên</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setWhich("version")}><FilePlus2 aria-hidden /> Upload version mới</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setWhich("images")}><ImagePlus aria-hidden /> Thêm ảnh</DropdownMenuItem>
          {canDelete && <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => setWhich("delete")}><Trash2 aria-hidden /> Xoá</DropdownMenuItem>
          </>}
        </DropdownMenuContent>
      </DropdownMenu>
      {which === "rename" && <RenameDialog doc={doc} onClose={close} onCloseAutoFocus={restore} />}
      {which === "version" && <VersionDialog doc={doc} onClose={close} onCloseAutoFocus={restore} />}
      {which === "images" && <ImagesDialog doc={doc} onChanged={onImagesChanged} onClose={close} onCloseAutoFocus={restore} />}
      {which === "delete" && <DeleteDialog doc={doc} onClose={close} onCloseAutoFocus={restore} />}
    </>
  )
}

type DialogProps = { doc: Doc; onClose: () => void; onCloseAutoFocus: (e: Event) => void }

function RenameDialog({ doc, onClose, onCloseAutoFocus }: DialogProps) {
  const [title, setTitle] = useState(doc.title)
  const rename = useRenameDocument(doc.projectId)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    rename.mutate({ id: doc.id, title: title.trim() }, { onSuccess: () => { toast.success("Đã đổi tên tài liệu"); onClose() } })
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <DialogHeader><DialogTitle>Đổi tên tài liệu</DialogTitle><DialogDescription>Tiêu đề hiện trong danh sách và trang đọc.</DialogDescription></DialogHeader>
          <Field>
            <FieldLabel htmlFor="rename-title">Tiêu đề</FieldLabel>
            <Input id="rename-title" value={title} maxLength={200} required onChange={(e) => setTitle(e.target.value)} />
          </Field>
          {rename.isError && <FieldError role="alert">{errorMessage(rename.error)}</FieldError>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Huỷ</Button>
            <Button type="submit" disabled={!title.trim() || rename.isPending}>{rename.isPending && <Spinner />} Lưu</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function VersionDialog({ doc, onClose, onCloseAutoFocus }: DialogProps) {
  const [file, setFile] = useState<File | null>(null)
  const [images, setImages] = useState<File[]>([])
  const [progress, setProgress] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [warnings, setWarnings] = useState<Warning[] | null>(null)
  const invalidate = useInvalidateDocs(doc.projectId)
  const accept = doc.format === "markdown" ? ".md,.markdown" : ".html,.htm"

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!file) return
    const invalid = validateFile(file)
    if (invalid) { setError(invalid); return }
    setBusy(true); setError("")
    try {
      const r = await uploadVersion(doc.id, file, setProgress)
      invalidate()
      toast.success(`Đã upload version ${r.version.number}`)
      let left = r.warnings
      // Gửi mọi ảnh đã chọn: đây là cách thay ảnh cũ.
      if (images.length) {
        const res = await addImages(doc.id, images)
        if (res.warnings) left = res.warnings
        if (res.errors.length) { setError(res.errors.slice(0, 3).join(". ")); setWarnings(left); return }
      }
      if (left.length) setWarnings(left)
      else onClose()
    } catch (err) {
      setError(uploadErrorText(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>Upload version mới</DialogTitle>
            <DialogDescription>Cho “{doc.title}”. File phải cùng loại ({doc.format === "markdown" ? "Markdown" : "HTML"}). Comment cũ sẽ được tìm lại vị trí trong version mới.</DialogDescription>
          </DialogHeader>
          {warnings ? (
            <div role="status" className="flex flex-col gap-2 text-sm">
              <p className="font-medium">Đã upload, nhưng có lưu ý:</p>
              <UploadWarnings docId={doc.id} warnings={warnings} onChange={setWarnings} />
            </div>
          ) : (
            <Field>
              <FieldLabel htmlFor="version-file">File</FieldLabel>
              <Input id="version-file" type="file" accept={accept || ACCEPT} onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError("") }} />
              <FieldLabel htmlFor="version-images">Ảnh kèm theo (tuỳ chọn)</FieldLabel>
              <Input id="version-images" type="file" multiple accept={IMAGE_ACCEPT} onChange={(e) => { setImages(Array.from(e.target.files ?? []).slice(0, MAX_IMAGES)); setError("") }} />
            </Field>
          )}
          {busy && <Progress value={progress * 100} aria-label="Tiến độ upload" />}
          {error && <FieldError role="alert">{error}</FieldError>}
          <DialogFooter>
            {warnings ? <Button type="button" onClick={onClose}>Đóng</Button> : (
              <>
                <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Huỷ</Button>
                <Button type="submit" disabled={!file || busy}>{busy && <Spinner />} Upload</Button>
              </>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ImagesDialog({ doc, onClose, onCloseAutoFocus, onChanged }: DialogProps & { onChanged?: () => void }) {
  const q = useQuery({ queryKey: ["warnings", doc.id], queryFn: () => getWarnings(doc.id), gcTime: 0 })
  const [fresh, setFresh] = useState<Warning[] | null>(null)
  const warnings = fresh ?? q.data
  // Ảnh mới chỉ hiện trong trang đọc sau khi dựng lại, nên báo cho nơi gọi lúc đóng.
  const close = () => { onClose(); if (fresh) onChanged?.() }
  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>Thêm ảnh</DialogTitle>
          <DialogDescription>Cho “{doc.title}”. Chọn ảnh trùng tên để thay ảnh đang dùng.</DialogDescription>
        </DialogHeader>
        <div role="status" className="flex flex-col gap-2 text-sm">
          {q.isError ? <FieldError role="alert">{errorMessage(q.error)}</FieldError>
            : !warnings ? <Spinner />
            : warnings.length ? <UploadWarnings docId={doc.id} warnings={warnings} />
            : <p>Không thiếu ảnh nào.</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>Đóng</Button>
          <AddImagesButton docId={doc.id} variant="default" label="Chọn ảnh" onDone={setFresh} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function DeleteDialog({ doc, onClose, onCloseAutoFocus }: DialogProps) {
  const del = useDeleteDocument(doc.projectId)
  return (
    <AlertDialog open onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>Xoá “{doc.title}”?</AlertDialogTitle>
          <AlertDialogDescription>Xoá vĩnh viễn tài liệu cùng mọi version và comment. Không khôi phục được.</AlertDialogDescription>
        </AlertDialogHeader>
        {del.isError && <FieldError>{errorMessage(del.error)}</FieldError>}
        <AlertDialogFooter>
          <AlertDialogCancel>Huỷ</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={del.isPending} onClick={(e) => {
            e.preventDefault()
            del.mutate(doc.id, { onSuccess: () => { toast.success("Đã xoá tài liệu"); onClose() } })
          }}>{del.isPending && <Spinner />} Xoá</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
