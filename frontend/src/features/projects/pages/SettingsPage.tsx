import { useState, type FormEvent } from "react"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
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
    <div className="flex max-w-xl flex-col gap-6">
      <title>{`Cài đặt | ${project.name} | Marko`}</title>
      {isAdmin && <GeneralForm key={project.updatedAt} project={project} />}
      <NotificationSwitch project={project} />
      <LeaveSection project={project} />
      {isAdmin && <DeleteSection project={project} />}
    </div>
  )
}

function GeneralForm({ project }: { project: Project }) {
  const [name, setName] = useState(project.name)
  const [description, setDescription] = useState(project.description)
  const update = useUpdateProject(project.id)
  const dirty = name.trim() !== project.name || description !== project.description
  const submit = (e: FormEvent) => {
    e.preventDefault()
    update.mutate({ name: name.trim(), description }, { onSuccess: () => toast.success("Đã lưu thay đổi") })
  }
  return (
    <form onSubmit={submit} noValidate aria-labelledby="general-h">
      <Card>
        <CardHeader>
          <CardTitle id="general-h" role="heading" aria-level={2} className="text-lg">Thông tin project</CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor="s-name">Tên project</FieldLabel>
              <Input id="s-name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="s-desc">Mô tả</FieldLabel>
              <Textarea id="s-desc" maxLength={500} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
              <FieldDescription>Tối đa 500 ký tự.</FieldDescription>
            </Field>
            {update.isError && <FieldError>{errorMessage(update.error)}</FieldError>}
          </FieldGroup>
        </CardContent>
        <CardFooter>
          <Button type="submit" disabled={!dirty || !name.trim() || update.isPending}>{update.isPending && <Spinner />} Lưu thay đổi</Button>
        </CardFooter>
      </Card>
    </form>
  )
}

function NotificationSwitch({ project }: { project: Project }) {
  const set = useSetNotifications(project.id)
  return (
    <Card aria-labelledby="noti-h" role="region">
      <CardHeader>
        <CardTitle id="noti-h" role="heading" aria-level={2} className="text-lg">Thông báo</CardTitle>
      </CardHeader>
      <CardContent>
        <Field orientation="horizontal">
          <FieldContent>
            <FieldLabel htmlFor="email-switch">Gửi email về comment trong project này</FieldLabel>
            <FieldDescription id="email-switch-d">Khi bạn được @mention, có trả lời trong thread bạn tham gia, hoặc có thread mới trên tài liệu bạn upload. Email đăng nhập và lời mời không bị ảnh hưởng.</FieldDescription>
          </FieldContent>
          <Switch id="email-switch" aria-describedby="email-switch-d" checked={project.emailEnabled} disabled={set.isPending}
            onCheckedChange={(v) => set.mutate(v, {
              onSuccess: () => toast.success(v ? "Đã bật email" : "Đã tắt email"),
              onError: (e) => toast.error(errorMessage(e)),
            })} />
        </Field>
      </CardContent>
    </Card>
  )
}

function LeaveSection({ project }: { project: Project }) {
  const me = useMe().data
  const remove = useRemoveMember(project.id)
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const lastAdmin = remove.error instanceof ApiError && remove.error.code === "LAST_ADMIN"
  return (
    <Card aria-labelledby="leave-h" role="region">
      <CardHeader>
        <CardTitle id="leave-h" role="heading" aria-level={2} className="text-lg">Rời project</CardTitle>
        <CardDescription>Bạn sẽ mất quyền truy cập. Comment của bạn vẫn được giữ lại.</CardDescription>
      </CardHeader>
      <CardFooter>
        <Button variant="outline" onClick={() => { remove.reset(); setOpen(true) }}>Rời project</Button>
      </CardFooter>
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
    </Card>
  )
}

function DeleteSection({ project }: { project: Project }) {
  const del = useDeleteProject(project.id)
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState("")
  return (
    <Card aria-labelledby="delete-h" role="region" className="border-destructive/50">
      <CardHeader>
        <CardTitle id="delete-h" role="heading" aria-level={2} className="text-lg text-destructive">Xoá project</CardTitle>
        <CardDescription>Xoá vĩnh viễn project cùng mọi tài liệu, version và comment. Không khôi phục được.</CardDescription>
      </CardHeader>
      <CardFooter>
        <Button variant="destructive" onClick={() => { del.reset(); setConfirm(""); setOpen(true) }}>Xoá project</Button>
      </CardFooter>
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
    </Card>
  )
}
