import { useRef, useState, type FormEvent, type ReactNode } from "react"
import { useNavigate } from "react-router-dom"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { errorMessage } from "@/lib/api"
import { useCreateProject } from "../api"

export function CreateProjectDialog({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [tried, setTried] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)
  const missing = tried && !name.trim()
  const create = useCreateProject()
  const navigate = useNavigate()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) { setTried(true); nameRef.current?.focus(); return }
    create.mutate({ name: name.trim(), description: description.trim() || undefined }, {
      onSuccess: (p) => { setOpen(false); navigate(`/p/${p.id}`) },
    })
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { create.reset(); setName(""); setDescription(""); setTried(false) } }}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>Tạo project</DialogTitle>
            <DialogDescription>Project chứa tài liệu và thành viên. Bạn sẽ là admin của project này.</DialogDescription>
          </DialogHeader>
          <Field data-invalid={missing || undefined}>
            <FieldLabel htmlFor="p-name">Tên project</FieldLabel>
            <Input ref={nameRef} id="p-name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off"
              aria-invalid={missing} aria-describedby={missing ? "p-name-error" : undefined} />
            {missing && <FieldError id="p-name-error">Hãy nhập tên project.</FieldError>}
          </Field>
          <Field>
            <FieldLabel htmlFor="p-desc">Mô tả (không bắt buộc)</FieldLabel>
            <Textarea id="p-desc" maxLength={500} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
            <FieldDescription>Tối đa 500 ký tự.</FieldDescription>
          </Field>
          {create.isError && <FieldError role="alert">{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Huỷ</Button>
            <Button type="submit" disabled={create.isPending}>{create.isPending && <Spinner />} Tạo project</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
