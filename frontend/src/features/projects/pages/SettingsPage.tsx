import { useState, type FormEvent } from "react"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SettingsRow as Row } from "@/components/SettingsRow"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { useMe } from "@/features/auth/api"
import { useRemoveMember } from "@/features/members/api"
import { ApiError, errorMessage } from "@/lib/api"
import type { Project } from "@/lib/types"
import { useDeleteProject, useSetNotifications, useUpdateProject } from "../api"
import { useProjectContext } from "../useProjectContext"

export function SettingsPage() {
  const project = useProjectContext()
  const isAdmin = project.role === "admin"
  return (
    <>
      <title>{`Cài đặt | ${project.name} | Marko`}</title>
      <h2 className="text-lg font-medium">Cài đặt</h2>
      <div className="mt-3 divide-y rounded-xl border bg-card">
        {isAdmin && <GeneralForm key={project.id} project={project} />}
        <NotificationSwitch project={project} />
      </div>
      <div className="mt-6 divide-y rounded-xl border border-destructive/40 bg-card">
        <LeaveSection project={project} />
        {isAdmin && <DeleteSection project={project} />}
      </div>
    </>
  )
}

export function GeneralForm({ project }: { project: Project }) {
  // null là chưa sửa: ô hiện giá trị mới nhất từ server, chữ đang gõ không bị ghi đè.
  const [draftName, setName] = useState<string | null>(null)
  const [draftDesc, setDescription] = useState<string | null>(null)
  const name = draftName ?? project.name
  const description = draftDesc ?? project.description
  const update = useUpdateProject(project.id)
  const dirty = name.trim() !== project.name || description !== project.description
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const sentName = name.trim(), sentDesc = description
    update.mutate({ name: sentName, description: sentDesc }, {
      onSuccess: () => {
        toast.success("Đã lưu thay đổi")
        // Chữ gõ thêm trong lúc lưu vẫn giữ.
        setName((v) => (v === null || v.trim() === sentName ? null : v))
        setDescription((v) => (v === sentDesc ? null : v))
      },
    })
  }
  return (
    <Row id="general-h" title="Thông tin project" description="Mọi thành viên đều thấy tên và mô tả này.">
      <form onSubmit={submit} noValidate aria-labelledby="general-h">
          <FieldGroup className="gap-4">
            <Field data-invalid={!name.trim() || undefined}>
              <FieldLabel htmlFor="s-name">Tên project</FieldLabel>
              <Input id="s-name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} aria-invalid={!name.trim()} aria-describedby={name.trim() ? undefined : "s-name-error"} />
              {!name.trim() && <FieldError id="s-name-error">Tên project không được để trống.</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor="s-desc">Mô tả</FieldLabel>
              <Textarea id="s-desc" maxLength={500} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
              <FieldDescription>Tối đa 500 ký tự.</FieldDescription>
            </Field>
            {update.isError && <FieldError>{errorMessage(update.error)}</FieldError>}
            <Button type="submit" className="w-fit" disabled={!dirty || !name.trim() || update.isPending}>{update.isPending && <Spinner />} Lưu thay đổi</Button>
          </FieldGroup>
      </form>
    </Row>
  )
}

function NotificationSwitch({ project }: { project: Project }) {
  const set = useSetNotifications(project.id)
  return (
    <Row id="noti-h" title="Thông báo" description="Chỉ áp dụng cho bạn, trong project này.">
        <Field orientation="horizontal">
          <FieldContent>
            <FieldLabel htmlFor="email-switch">Gửi email về hoạt động trong project này</FieldLabel>
            <FieldDescription id="email-switch-d">Khi bạn được @mention, có trả lời trong thread bạn tham gia, có thread mới trên tài liệu bạn upload, hoặc có version mới trên tài liệu bạn đã comment. Email gộp theo tài liệu và gửi sau vài phút. Chuông trong app luôn bật. Email đăng nhập và lời mời không bị ảnh hưởng.</FieldDescription>
          </FieldContent>
          <Switch id="email-switch" aria-describedby="email-switch-d" checked={project.emailEnabled} disabled={set.isPending}
            onCheckedChange={(v) => set.mutate(v, {
              onSuccess: () => toast.success(v ? "Đã bật email" : "Đã tắt email"),
              onError: (e) => toast.error(errorMessage(e)),
            })} />
        </Field>
    </Row>
  )
}

function LeaveSection({ project }: { project: Project }) {
  const me = useMe().data
  const remove = useRemoveMember(project.id)
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const lastAdmin = remove.error instanceof ApiError && remove.error.code === "LAST_ADMIN"
  return (
    <Row id="leave-h" title="Rời project" description="Bạn sẽ mất quyền truy cập. Comment của bạn vẫn được giữ lại.">
      <Button variant="outline" onClick={() => { remove.reset(); setOpen(true) }}>Rời project</Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rời “{project.name}”?</AlertDialogTitle>
            <AlertDialogDescription>Bạn cần được mời lại để vào project này.</AlertDialogDescription>
          </AlertDialogHeader>
          {lastAdmin && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>Bạn là admin cuối cùng nên chưa rời được. Hãy cấp quyền admin cho một thành viên khác ở trang Thành viên, hoặc xoá project nếu không cần nữa.</AlertDescription>
            </Alert>
          )}
          {remove.isError && !lastAdmin && <FieldError>{errorMessage(remove.error)}</FieldError>}
          <AlertDialogFooter>
            <AlertDialogCancel>Huỷ</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={remove.isPending || !me} onClick={(e) => {
              e.preventDefault()
              if (me) remove.mutate(me.id, { onSuccess: () => { setOpen(false); toast.success("Bạn đã rời project"); navigate("/", { replace: true }) } })
            }}>Rời project</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Row>
  )
}

function DeleteSection({ project }: { project: Project }) {
  const del = useDeleteProject(project.id)
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState("")
  return (
    <Row id="delete-h" title="Xoá project" description="Xoá vĩnh viễn project cùng mọi tài liệu, version và comment. Không khôi phục được.">
      <Button variant="destructive-outline" onClick={() => { del.reset(); setConfirm(""); setOpen(true) }}>Xoá project</Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xoá “{project.name}”?</AlertDialogTitle>
            <AlertDialogDescription>Việc này xoá vĩnh viễn mọi tài liệu và comment trong project.</AlertDialogDescription>
          </AlertDialogHeader>
          <Field>
            <FieldLabel htmlFor="confirm-name">Gõ lại tên project để xác nhận</FieldLabel>
            <Input id="confirm-name" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
            <FieldDescription>Tên project: <strong className="break-all">{project.name}</strong></FieldDescription>
          </Field>
          {del.isError && <FieldError>{errorMessage(del.error)}</FieldError>}
          <AlertDialogFooter>
            <AlertDialogCancel>Huỷ</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={confirm !== project.name || del.isPending} onClick={(e) => {
              e.preventDefault()
              del.mutate(confirm, { onSuccess: () => { setOpen(false); toast.success("Đã xoá project"); navigate("/", { replace: true }) } })
            }}>{del.isPending && <Spinner />} Xoá vĩnh viễn</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Row>
  )
}
