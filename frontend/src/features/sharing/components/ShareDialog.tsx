import { useEffect, useRef, useState, type FormEvent } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FieldError } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { PersonAvatar } from "@/components/PersonAvatar"
import { ErrorState } from "@/components/states"
import { ApiError, errorMessage } from "@/lib/api"
import { copyToClipboard } from "@/lib/clipboard"
import { documentKey } from "@/features/documents/api"
import type { DocDetail, LinkRole, ShareResult, ShareRole } from "@/lib/types"
import { useAddShares, useRemoveShare, useSetLink, useSetShareRole, useSharing } from "../api"

const roleText: Record<ShareRole, string> = { viewer: "Người xem", commenter: "Người bình luận", editor: "Người chỉnh sửa" }
const resultText: Record<ShareResult["status"], string> = {
  sent: "Đã gửi",
  invalid: "Email không hợp lệ",
  already_member: "Đã có quyền từ project",
  send_failed: "Đã thêm, nhưng chưa gửi được email",
}
const linkCaption = (r: LinkRole) =>
  r === "restricted" ? "Chỉ thành viên project và người được mời mở được."
    : r === "viewer" ? "Ai có đường liên kết cũng xem được, không cần đăng nhập."
    : `Ai có đường liên kết và đã đăng nhập đều ${r === "commenter" ? "bình luận" : "chỉnh sửa"} được. Người chưa đăng nhập chỉ xem được.`

function RoleSelect({ value, onChange, disabled, label, removable }: { value: ShareRole; onChange: (v: ShareRole | "remove") => void; disabled?: boolean; label: string; removable?: boolean }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as ShareRole | "remove")} disabled={disabled}>
      <SelectTrigger aria-label={label} className="h-11 w-44 shrink-0 lg:h-9"><SelectValue /></SelectTrigger>
      <SelectContent>
        {(Object.keys(roleText) as ShareRole[]).map((r) => <SelectItem key={r} value={r}>{roleText[r]}</SelectItem>)}
        {removable && <><SelectSeparator /><SelectItem value="remove">Xoá quyền</SelectItem></>}
      </SelectContent>
    </Select>
  )
}

export function ShareDialog({ doc, onClose }: { doc: DocDetail; onClose: () => void }) {
  const qc = useQueryClient()
  const q = useSharing(doc.id, true)
  const add = useAddShares(doc.id)
  const setRole = useSetShareRole(doc.id)
  const remove = useRemoveShare(doc.id)
  const setLink = useSetLink(doc.id)
  const [text, setText] = useState("")
  const [role, setNewRole] = useState<ShareRole>("viewer")
  const [err, setErr] = useState("")
  const [results, setResults] = useState<ShareResult[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null) // email của dòng đang lưu
  const area = useRef<HTMLTextAreaElement>(null)

  // Không còn quyền chia sẻ (bị hạ quyền hoặc tài liệu bị xoá): đóng hộp và để trang đọc tự cập nhật.
  const failedRef = useRef<(e: unknown) => void>(() => {})
  const failed = (e: unknown) => {
    if (e instanceof ApiError && (e.status === 403 || e.status === 404)) {
      onClose()
      void qc.invalidateQueries({ queryKey: documentKey(doc.id) })
      toast.error("Bạn không còn quyền chia sẻ tài liệu này.")
    } else if (e !== q.error) toast.error(errorMessage(e))
  }
  failedRef.current = failed
  const loadError = q.error
  useEffect(() => { if (loadError) failedRef.current(loadError) }, [loadError])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const emails = Array.from(new Set(text.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean)))
    if (emails.length === 0) { setErr("Hãy nhập ít nhất một email."); area.current?.focus(); return }
    if (emails.length > 20) { setErr("Mỗi lần chia sẻ tối đa 20 email."); return }
    setErr("")
    add.mutate({ emails, role }, { onSuccess: (r) => { setResults(r.results); setText("") }, onError: failed })
  }
  const change = (email: string, v: ShareRole | "remove") => {
    setBusy(email)
    const opts = { onError: failed, onSettled: () => setBusy(null) }
    if (v === "remove") remove.mutate(email, opts)
    else setRole.mutate({ email, role: v }, opts)
  }
  const resend = (email: string, r: ShareRole) => {
    setBusy(email)
    add.mutate({ emails: [email], role: r }, {
      onSuccess: (x) => x.results[0]?.status === "sent" ? toast.success(`Đã gửi lại email tới ${email}`) : toast.error(`Chưa gửi được email tới ${email}. Hãy thử lại sau.`),
      onError: failed, onSettled: () => setBusy(null),
    })
  }
  const link = (v: string) => setLink.mutate((v === "restricted" ? "restricted" : v === "any" ? "viewer" : v) as LinkRole, { onError: failed })

  const data = q.data
  const linkRole = data?.linkRole ?? doc.linkRole
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="break-words">Chia sẻ "{doc.title}"</DialogTitle>
          <DialogDescription>Mời người khác bằng email hoặc cho phép ai có đường liên kết mở tài liệu.</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} noValidate className="flex flex-col gap-2">
          <Textarea ref={area} rows={2} value={text} onChange={(e) => { setText(e.target.value); setErr("") }} placeholder="an@example.com, binh@example.com" aria-label="Email người được chia sẻ" aria-invalid={!!err} />
          {err && <FieldError>{err}</FieldError>}
          <div className="flex flex-wrap items-center gap-2">
            <RoleSelect value={role} onChange={(v) => v !== "remove" && setNewRole(v)} label="Vai trò của người được thêm" />
            <Button type="submit" className="h-11 lg:h-9" disabled={add.isPending}>{add.isPending && <Spinner />} Gửi</Button>
          </div>
          <div aria-live="polite">
            {results && (
              <ul className="mt-1 flex flex-col gap-1 text-sm">
                {results.map((r) => <li key={r.email} className="flex justify-between gap-3"><span className="break-all">{r.email}</span><span className={r.status === "sent" ? "text-muted-foreground" : "text-destructive"}>{resultText[r.status]}</span></li>)}
              </ul>
            )}
          </div>
        </form>

        <section aria-labelledby="share-people" className="flex flex-col gap-2">
          <h3 id="share-people" className="text-sm font-medium">Người có quyền truy cập</h3>
          {q.isPending ? <div className="space-y-2" role="status"><span className="sr-only">Đang tải…</span><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
            : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
            : (
              <ul className="flex flex-col gap-2">
                {data!.members.map((m) => (
                  <li key={m.id} className="flex items-center gap-3">
                    <PersonAvatar name={m.name} url={m.avatarUrl} />
                    <span className="min-w-0 flex-1 truncate text-sm">{m.name}</span>
                    <span className="shrink-0 text-sm text-muted-foreground">{m.role === "owner" ? "Admin project · chỉnh sửa" : "Thành viên project · bình luận"}</span>
                  </li>
                ))}
                {data!.shares.map((s) => (
                  <li key={s.email} className="flex flex-wrap items-center gap-3">
                    <PersonAvatar name={s.person?.name ?? s.email} url={s.person?.avatarUrl} />
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="block truncate">{s.person ? s.person.name : s.email}</span>
                      <span className="block truncate text-xs text-muted-foreground">{s.person ? s.email : "Chưa có tài khoản"}</span>
                    </span>
                    {s.sendFailed && <Button variant="outline" size="sm" className="h-11 lg:h-8" disabled={busy === s.email} onClick={() => resend(s.email, s.role)}>Gửi lại email</Button>}
                    <RoleSelect value={s.role} removable label={`Quyền của ${s.email}`} disabled={busy === s.email} onChange={(v) => change(s.email, v)} />
                  </li>
                ))}
              </ul>
            )}
        </section>

        <section aria-labelledby="share-link" className="flex flex-col gap-2">
          <h3 id="share-link" className="text-sm font-medium">Quyền truy cập chung</h3>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={linkRole === "restricted" ? "restricted" : "any"} onValueChange={link} disabled={!data || setLink.isPending}>
              <SelectTrigger aria-label="Quyền truy cập chung" className="h-11 w-60 lg:h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="restricted">Hạn chế</SelectItem>
                <SelectItem value="any">Bất kỳ ai có đường liên kết</SelectItem>
              </SelectContent>
            </Select>
            {linkRole !== "restricted" && <RoleSelect value={linkRole} label="Vai trò theo đường liên kết" disabled={setLink.isPending} onChange={(v) => v !== "remove" && setLink.mutate(v, { onError: failed })} />}
          </div>
          <p className="text-sm text-muted-foreground">{linkCaption(linkRole)}</p>
        </section>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="outline" className="h-11 lg:h-9" onClick={async () => {
            const ok = await copyToClipboard(`${window.location.origin}/p/${doc.projectId}/d/${doc.id}`)
            if (ok) toast.success("Đã sao chép đường liên kết")
            else toast.error("Không sao chép được. Hãy chép từ thanh địa chỉ.")
          }}>Sao chép đường liên kết</Button>
          <Button className="h-11 lg:h-9" onClick={onClose}>Xong</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
