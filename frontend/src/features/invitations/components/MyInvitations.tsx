import { useNavigate } from "react-router-dom"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { errorMessage } from "@/lib/api"
import { formatRelative } from "@/lib/format"
import { useAcceptMyInvitation, useDeclineMyInvitation, useMyInvitations } from "../api"

/** Lời mời gửi tới email của người dùng. Lỗi tải thì ẩn, không chặn danh sách project. */
export function MyInvitations() {
  const q = useMyInvitations()
  const accept = useAcceptMyInvitation()
  const decline = useDeclineMyInvitation()
  const busy = accept.isPending || decline.isPending
  const navigate = useNavigate()
  if (!q.data || q.data.length === 0) return null
  return (
    <section aria-labelledby="my-invites-h" className="mt-6 rounded-xl border bg-card">
      <h2 id="my-invites-h" className="border-b px-5 py-3 text-base font-medium">Lời mời vào project</h2>
      <ul className="divide-y">
        {q.data.map((inv) => (
          <li key={inv.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div className="min-w-0">
              <p className="font-medium">{inv.projectName}</p>
              <p className="text-sm text-muted-foreground">
                {inv.inviterName ?? "Một thành viên"} mời bạn làm {inv.role === "admin" ? "Admin" : "Member"} · hết hạn {formatRelative(inv.expiresAt)}
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="h-11 sm:h-9" disabled={busy} onClick={() => decline.mutate(inv.id, {
                onSuccess: () => toast.success(`Đã từ chối lời mời vào “${inv.projectName}”`),
                onError: (e) => toast.error(errorMessage(e, "Không từ chối được lời mời.")),
              })}>
                {decline.isPending && decline.variables === inv.id && <Spinner />} Từ chối<span className="sr-only"> lời mời vào {inv.projectName}</span>
              </Button>
              <Button className="h-11 sm:h-9" disabled={busy} onClick={() => accept.mutate(inv.id, {
                onSuccess: (r) => navigate(`/p/${r.projectId}`),
                onError: (e) => toast.error(errorMessage(e, "Không nhận được lời mời.")),
              })}>
                {accept.isPending && accept.variables === inv.id && <Spinner />} Tham gia
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
