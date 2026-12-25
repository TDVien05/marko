import { useState } from "react"
import { Trash2 } from "lucide-react"
import { toast } from "sonner"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { FieldError } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { LoadingState, QueryError } from "@/components/states"
import { PersonAvatar } from "@/components/PersonAvatar"
import { useMe } from "@/features/auth/api"
import { InviteForm, SentInvitations } from "@/features/invitations/components/InvitePanel"
import { useProjectContext } from "@/features/projects/useProjectContext"
import { errorMessage, ApiError } from "@/lib/api"
import { formatDate } from "@/lib/format"
import { cn } from "@/lib/utils"
import type { Member, Role } from "@/lib/types"
import { useChangeRole, useMembers, useRemoveMember } from "../api"

const roleLabel = (r: Role) => (r === "admin" ? "Admin" : "Member")

export function MembersPage() {
  const project = useProjectContext()
  const isAdmin = project.role === "admin"
  const me = useMe().data
  const q = useMembers(project.id)
  const changeRole = useChangeRole(project.id)
  const remove = useRemoveMember(project.id)
  const [toRemove, setToRemove] = useState<Member | null>(null)

  const onRole = (m: Member, role: Role) =>
    changeRole.mutate({ userId: m.id, role }, {
      onSuccess: () => toast.success(`Đã đổi vai trò của ${m.name} thành ${roleLabel(role)}`),
      onError: (e) => toast.error(e instanceof ApiError && e.code === "LAST_ADMIN" ? "Project phải còn ít nhất một admin. Hãy chọn admin khác trước." : errorMessage(e)),
    })

  return (
    <div className={cn("grid items-start gap-8", isAdmin && "xl:grid-cols-[minmax(0,1fr)_20rem] xl:grid-rows-[auto_1fr]")}>
      <title>{`Thành viên | ${project.name} | Marko`}</title>
      <section aria-labelledby="members-h" className="space-y-3 xl:col-start-1 xl:row-start-1">
        <h2 id="members-h" className="text-lg font-medium">Thành viên ({q.data?.length ?? project.memberCount})</h2>
        {q.isPending ? <LoadingState label="Đang tải thành viên…" />
          : q.isError ? <QueryError error={q.error} onRetry={() => q.refetch()} />
          : (
            <div className="overflow-hidden rounded-xl border bg-card [&_:is(th,td):first-child]:pl-4 [&_:is(th,td):last-child]:pr-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tên</TableHead>
                  <TableHead>Vai trò</TableHead>
                  <TableHead className="hidden sm:table-cell">Tham gia</TableHead>
                  {isAdmin && <TableHead className="w-12"><span className="sr-only">Hành động</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {q.data.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="w-full py-3 whitespace-normal sm:w-auto">
                      <Item size="sm" className="gap-3 border-0 p-0">
                        <ItemMedia className="hidden sm:flex"><PersonAvatar name={m.name} url={m.avatarUrl} className="shrink-0" /></ItemMedia>
                        <ItemContent className="min-w-0 gap-0">
                          <ItemTitle className="flex-wrap font-medium break-words"><span>{m.name}{m.id === me?.id && <span className="font-normal text-muted-foreground"> (bạn)</span>}</span></ItemTitle>
                          <ItemDescription className="line-clamp-none text-xs wrap-anywhere sm:text-sm">{m.email.split("@")[0]}<wbr />@{m.email.split("@")[1]}</ItemDescription>
                        </ItemContent>
                      </Item>
                    </TableCell>
                    <TableCell>
                      {isAdmin ? (
                        <Select value={m.role} onValueChange={(v) => onRole(m, v as Role)} disabled={changeRole.isPending}>
                          <SelectTrigger className="w-28" aria-label={`Vai trò của ${m.name}`}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="admin">Admin</SelectItem>
                            <SelectItem value="member">Member</SelectItem>
                          </SelectContent>
                        </Select>
                      ) : <Badge variant="outline">{roleLabel(m.role)}</Badge>}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell text-muted-foreground">{formatDate(m.joinedAt)}</TableCell>
                    {isAdmin && (
                      <TableCell>
                        {m.id !== me?.id && (
                          <Button variant="ghost" size="icon" className="size-11 sm:size-9" aria-label={`Xoá ${m.name} khỏi project`} onClick={() => setToRemove(m)}>
                            <Trash2 aria-hidden />
                          </Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </div>
          )}
      </section>

      {isAdmin && <InviteForm projectId={project.id} className="xl:col-start-2 xl:row-span-2 xl:row-start-1" />}
      {isAdmin && <SentInvitations projectId={project.id} className="xl:col-start-1 xl:row-start-2" />}

      <AlertDialog open={!!toRemove} onOpenChange={(o) => { if (!o) { setToRemove(null); remove.reset() } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xoá {toRemove?.name} khỏi project?</AlertDialogTitle>
            <AlertDialogDescription>Họ mất quyền truy cập ngay. Comment của họ vẫn được giữ lại.</AlertDialogDescription>
          </AlertDialogHeader>
          {remove.isError && <FieldError>{errorMessage(remove.error)}</FieldError>}
          <AlertDialogFooter>
            <AlertDialogCancel>Huỷ</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={(e) => {
              e.preventDefault()
              if (toRemove) remove.mutate(toRemove.id, { onSuccess: () => { toast.success(`Đã xoá ${toRemove.name}`); setToRemove(null) } })
            }} disabled={remove.isPending}>Xoá</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
