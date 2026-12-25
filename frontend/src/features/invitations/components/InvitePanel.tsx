import { useState, type FormEvent } from "react"
import { RotateCw, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Item, ItemActions, ItemContent, ItemGroup, ItemTitle } from "@/components/ui/item"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { LoadingState, QueryError } from "@/components/states"
import { errorMessage } from "@/lib/api"
import { formatDateTime } from "@/lib/format"
import type { Invitation, InviteResult, Role } from "@/lib/types"
import { useInvitations, useInvite, useResendInvitation, useRevokeInvitation } from "../api"

const statusText: Record<InviteResult["status"], string> = {
  sent: "Đã gửi",
  invalid: "Email sai định dạng",
  already_member: "Đã là thành viên",
  send_failed: "Gửi lỗi, hãy gửi lại ở danh sách bên dưới",
}

const badges = (inv: Invitation) => (
  <div className="flex flex-wrap gap-1">
    {inv.declined ? <Badge variant="outline">Đã từ chối</Badge> : inv.expired ? <Badge variant="destructive">Hết hạn</Badge> : <Badge variant="secondary">Đang chờ</Badge>}
    {inv.sendFailed && <Badge variant="outline">Gửi lỗi</Badge>}
  </div>
)

export function InvitePanel({ projectId }: { projectId: string }) {
  const [text, setText] = useState("")
  const [role, setRole] = useState<Role>("member")
  const [tooMany, setTooMany] = useState(false)
  const [results, setResults] = useState<InviteResult[] | null>(null)
  const invite = useInvite(projectId)
  const list = useInvitations(projectId, true)
  const resend = useResendInvitation(projectId)
  const revoke = useRevokeInvitation(projectId)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const emails = Array.from(new Set(text.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean)))
    if (emails.length === 0) return
    if (emails.length > 20) { setTooMany(true); return }
    setTooMany(false)
    invite.mutate({ emails, role }, { onSuccess: (r) => { setResults(r.results); setText("") } })
  }

  return (
    <Card aria-labelledby="invite-h" role="region" className="shadow-none">
      <CardHeader className="px-4 sm:px-6">
        <CardTitle id="invite-h" role="heading" aria-level={2} className="text-lg font-medium">Mời thành viên</CardTitle>
        <CardDescription>Người nhận lời mời phải đăng nhập bằng đúng email được mời.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6 px-4 sm:px-6">
      <form onSubmit={submit} className="max-w-xl" noValidate>
        <FieldGroup className="gap-4">
          <Field data-invalid={tooMany || undefined}>
            <FieldLabel htmlFor="invite-emails">Email</FieldLabel>
            <Textarea id="invite-emails" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="an@example.com, binh@example.com" aria-invalid={tooMany} />
            {tooMany ? <FieldError>Mỗi lần mời tối đa 20 email.</FieldError> : <FieldDescription>Nhập nhiều email, cách nhau bằng dấu phẩy, khoảng trắng hoặc xuống dòng. Tối đa 20.</FieldDescription>}
          </Field>
          <Field>
            <FieldLabel htmlFor="invite-role">Vai trò</FieldLabel>
            <Select value={role} onValueChange={(v) => setRole(v as Role)}>
              <SelectTrigger id="invite-role" className="w-40"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="member">Member</SelectItem>
                <SelectItem value="admin">Admin</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          {invite.isError && <FieldError>{errorMessage(invite.error)}</FieldError>}
          <Button type="submit" className="w-fit" disabled={invite.isPending || !text.trim()}>{invite.isPending && <Spinner />} Gửi lời mời</Button>
        </FieldGroup>
      </form>

      <div aria-live="polite">
        {results && (
          <div className="flex max-w-xl flex-col gap-2">
            <h3 className="text-sm font-medium">Kết quả</h3>
            <ItemGroup className="gap-2">
              {results.map((r) => (
                <div key={r.email} role="listitem">
                  <Item variant="outline" size="sm">
                    <ItemContent><ItemTitle className="break-all">{r.email}</ItemTitle></ItemContent>
                    <ItemActions><Badge variant={r.status === "sent" ? "secondary" : "outline"} className="h-auto whitespace-normal text-center">{statusText[r.status]}</Badge></ItemActions>
                  </Item>
                </div>
              ))}
            </ItemGroup>
          </div>
        )}
      </div>

      <div className="space-y-2 border-t pt-6">
        <h3 className="font-medium">Lời mời đã gửi</h3>
        {list.isPending ? <LoadingState label="Đang tải lời mời…" />
          : list.isError ? <QueryError error={list.error} onRetry={() => list.refetch()} />
          : list.data.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có lời mời nào. Lời mời đã gửi sẽ hiện ở đây. Ai tham gia thì chuyển lên danh sách thành viên.</p>
          : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Email</TableHead>
                  <TableHead className="hidden sm:table-cell">Trạng thái</TableHead>
                  <TableHead className="text-right"><span className="sr-only">Hành động</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.data.map((inv) => (
                  <TableRow key={inv.id}>
                    <TableCell className="whitespace-normal">
                      <div className="break-all font-medium">{inv.email}</div>
                      <div className="text-xs text-muted-foreground">{inv.role === "admin" ? "Admin" : "Member"} · Hạn {formatDateTime(inv.expiresAt)}</div>
                      <div className="mt-1 sm:hidden">{badges(inv)}</div>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">{badges(inv)}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button variant="outline" size="sm" className="h-11 sm:h-8" disabled={resend.isPending} onClick={() => resend.mutate(inv.id, {
                          onSuccess: (r) => r.sendFailed
                            ? toast.error(`Chưa gửi được email tới ${inv.email}. Hãy thử lại sau.`)
                            : toast.success(`Đã gửi lại lời mời tới ${inv.email}`),
                          onError: (e) => toast.error(errorMessage(e)),
                        })}>
                          <RotateCw aria-hidden /> Gửi lại<span className="sr-only"> tới {inv.email}</span>
                        </Button>
                        <Button variant="ghost" size="icon-sm" className="size-11 sm:size-8" aria-label={`Thu hồi lời mời của ${inv.email}`} disabled={revoke.isPending} onClick={() => revoke.mutate(inv.id, {
                          onSuccess: () => toast.success("Đã thu hồi lời mời"),
                          onError: (e) => toast.error(errorMessage(e)),
                        })}>
                          <Trash2 aria-hidden />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
      </div>
      </CardContent>
    </Card>
  )
}
