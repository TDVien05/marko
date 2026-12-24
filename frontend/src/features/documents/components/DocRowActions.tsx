import { useRef, useState, type FormEvent } from "react"
import { FilePlus2, MoreHorizontal, Pencil, Trash2, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Spinner } from "@/components/ui/spinner"
import { errorMessage } from "@/lib/api"
import type { Doc, Warning } from "@/lib/types"
import { uploadVersion, useDeleteDocument, useInvalidateDocs, useRenameDocument } from "../api"
import { ACCEPT, uploadErrorText, validateFile, warningText } from "../upload"

type Which = null | "rename" | "version" | "delete"

export function DocRowActions({ doc }: { doc: Doc }) {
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
          <DropdownMenuItem onSelect={() => setWhich("rename")}><Pencil aria-hidden /> Đổi tên</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setWhich("version")}><FilePlus2 aria-hidden /> Upload version mới</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setWhich("delete")}><Trash2 aria-hidden /> Xoá</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {which === "rename" && <RenameDialog doc={doc} onClose={close} onCloseAutoFocus={restore} />}
      {which === "version" && <VersionDialog doc={doc} onClose={close} onCloseAutoFocus={restore} />}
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
      if (r.warnings.length) setWarnings(r.warnings)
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
              {warnings.map((w) => <Alert key={w.code}><TriangleAlert aria-hidden /><AlertDescription>{warningText(w)}</AlertDescription></Alert>)}
            </div>
          ) : (
            <Field>
              <FieldLabel htmlFor="version-file">File</FieldLabel>
              <Input id="version-file" type="file" accept={accept || ACCEPT} onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError("") }} />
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
