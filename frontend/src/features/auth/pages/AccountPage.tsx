import { useState, type FormEvent } from "react"
import { Link } from "react-router-dom"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { LoadingState } from "@/components/states"
import { SettingsRow } from "@/components/SettingsRow"
import { ApiError, errorMessage } from "@/lib/api"
import type { User } from "@/lib/types"
import { accountDeletionKey, useAccountDeletion, useDeleteAccount, useMe, useUpdateMe } from "../api"

export function AccountPage() {
  const me = useMe().data
  if (!me) return null
  return (
    <>
      <title>Tài khoản | Marko</title>
      <h1 className="text-[1.75rem] leading-9 font-medium">Tài khoản</h1>
      <div className="mt-6 divide-y rounded-xl border bg-card">
        <ProfileForm me={me} />
      </div>
      <div className="mt-6 divide-y rounded-xl border border-destructive/40 bg-card">
        <DeleteSection me={me} />
      </div>
    </>
  )
}

function ProfileForm({ me }: { me: User }) {
  const [name, setName] = useState(me.name)
  const update = useUpdateMe()
  const dirty = name.trim() !== me.name
  const submit = (e: FormEvent) => {
    e.preventDefault()
    update.mutate(name.trim(), { onSuccess: () => toast.success("Đã lưu tên") })
  }
  return (
    <SettingsRow id="profile-h" title="Hồ sơ" description="Tên này hiện với thành viên cùng project. Comment cũ vẫn giữ chữ @tên bạn đã gõ trước đó.">
      <form onSubmit={submit} noValidate aria-labelledby="profile-h">
        <FieldGroup className="gap-4">
          <Field data-invalid={!name.trim() || undefined}>
            <FieldLabel htmlFor="acc-name">Tên hiển thị</FieldLabel>
            <Input id="acc-name" required maxLength={100} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={!name.trim()} aria-describedby={name.trim() ? undefined : "acc-name-error"} />
            {!name.trim() && <FieldError id="acc-name-error">Tên không được để trống.</FieldError>}
          </Field>
          <Field>
            <FieldLabel htmlFor="acc-email">Email</FieldLabel>
            <Input id="acc-email" readOnly value={me.email} />
            <FieldDescription>Email dùng để đăng nhập nên không đổi được.</FieldDescription>
          </Field>
          {update.isError && <FieldError>{errorMessage(update.error)}</FieldError>}
          <Button type="submit" className="w-fit" disabled={!dirty || !name.trim() || update.isPending}>{update.isPending && <Spinner />} Lưu tên</Button>
        </FieldGroup>
      </form>
    </SettingsRow>
  )
}

function DeleteSection({ me }: { me: User }) {
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState("")
  const qc = useQueryClient()
  const q = useAccountDeletion(open)
  const del = useDeleteAccount()
  const data = q.data && !q.isFetching ? q.data : null
  const blocking = data?.blocking ?? []
  const conflict = del.error instanceof ApiError && del.error.status === 409
  const matches = email.trim().toLowerCase() === me.email.toLowerCase()

  const openDialog = () => {
    qc.removeQueries({ queryKey: accountDeletionKey })
    del.reset()
    setEmail("")
    setOpen(true)
  }
  const confirm = () => {
    if (!data) return
    del.mutate({ confirmEmail: email.trim(), deletingIds: data.deleting.map((p) => p.id) }, {
      onSuccess: () => window.location.assign("/"),
      onError: (e) => { if (e instanceof ApiError && e.status === 409) q.refetch() },
    })
  }

  return (
    <SettingsRow id="delete-account-h" title="Xoá tài khoản" description="Xoá vĩnh viễn tài khoản của bạn. Không khôi phục được.">
      <Button variant="destructive-outline" onClick={openDialog}>Xoá tài khoản</Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xoá tài khoản của bạn?</AlertDialogTitle>
            <AlertDialogDescription>Bạn sẽ bị đăng xuất và rời mọi project. Comment của bạn vẫn ở lại, hiện là “Người dùng đã xoá”.</AlertDialogDescription>
          </AlertDialogHeader>
          {q.isError ? (
            <div className="space-y-2" role="alert">
              <FieldError>{errorMessage(q.error)}</FieldError>
              <Button variant="outline" size="sm" className="h-11 sm:h-8" onClick={() => q.refetch()}>Thử lại</Button>
            </div>
          ) : !data ? (
            <LoadingState label="Đang kiểm tra các project của bạn…" />
          ) : (
            <>
              {blocking.length > 0 && (
                <Alert variant="destructive" role="alert">
                  <AlertTitle className="line-clamp-none">Chưa xoá được vì bạn là admin duy nhất của:</AlertTitle>
                  <AlertDescription>
                    <ul className="list-disc pl-5">
                      {blocking.map((p) => (
                        <li key={p.id}><Link to={`/p/${p.id}/members`} className="min-h-11 inline-flex items-center underline sm:min-h-0" onClick={() => setOpen(false)}>{p.name}</Link></li>
                      ))}
                    </ul>
                    <p className="mt-2">Hãy cấp quyền admin cho người khác ở trang Thành viên của từng project.</p>
                  </AlertDescription>
                </Alert>
              )}
              {data.deleting.length > 0 && (
                <Alert role="alert">
                  <AlertTitle className="line-clamp-none">Những project chỉ có mình bạn sẽ bị xoá cùng mọi tài liệu và comment:</AlertTitle>
                  <AlertDescription>
                    <ul className="list-disc pl-5">{data.deleting.map((p) => <li key={p.id} className="break-all">{p.name}</li>)}</ul>
                  </AlertDescription>
                </Alert>
              )}
              {blocking.length === 0 && (
                <Field>
                  <FieldLabel htmlFor="confirm-email">Gõ lại email của bạn để xác nhận</FieldLabel>
                  <Input id="confirm-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
                  <FieldDescription>Email của bạn: <strong className="break-all">{me.email}</strong></FieldDescription>
                </Field>
              )}
            </>
          )}
          {del.isError && (
            <FieldError>{conflict ? "Danh sách project vừa thay đổi. Hãy xem lại rồi xác nhận lần nữa." : errorMessage(del.error)}</FieldError>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Huỷ</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={!data || blocking.length > 0 || !matches || del.isPending} onClick={(e) => { e.preventDefault(); confirm() }}>
              {del.isPending && <Spinner />} Xoá vĩnh viễn
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsRow>
  )
}
