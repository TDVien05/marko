import { Link, Navigate, useNavigate, useParams } from "react-router-dom"
import { MailWarning } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { FieldDescription } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import { LoadingState, ErrorState } from "@/components/states"
import { AuthLayout } from "@/features/auth/components/AuthLayout"
import { useLogout, useMe } from "@/features/auth/api"
import { ApiError, errorMessage } from "@/lib/api"
import { loginUrl } from "@/lib/next"
import { useAcceptInvitation, useDeclineInvitation, useInvitePreview } from "../api"

export function InvitePage() {
  const { token = "" } = useParams()
  const navigate = useNavigate()
  const me = useMe()
  const preview = useInvitePreview(token, me.isPending ? "…" : (me.data?.id ?? null))
  const accept = useAcceptInvitation()
  const decline = useDeclineInvitation()
  const logout = useLogout()
  const here = `/invite/${token}`

  if (decline.isSuccess) {
    return (
      <AuthLayout title="Đã từ chối lời mời" description="Admin của project sẽ thấy bạn đã từ chối. Nếu đổi ý, hãy nhờ họ gửi lại lời mời.">
        <Button asChild className="h-11 w-full sm:h-9"><Link to="/">Về trang chủ</Link></Button>
      </AuthLayout>
    )
  }

  if (me.isPending || preview.isPending) return <AuthLayout title="Lời mời tham gia project"><LoadingState label="Đang kiểm tra lời mời…" /></AuthLayout>

  if (preview.isError) {
    const e = preview.error
    if (e instanceof ApiError && (e.status === 410 || e.status === 404)) {
      return (
        <AuthLayout title="Lời mời không dùng được">
          <FieldDescription>
            {e.status === 410
              ? "Lời mời này đã hết hạn, đã được trả lời hoặc đã bị thu hồi. Hãy liên hệ admin của project để nhận lời mời mới."
              : "Không tìm thấy lời mời này. Hãy kiểm tra lại link trong email."}
          </FieldDescription>
          <Button asChild className="h-11 w-full sm:h-9"><Link to="/">Về trang chủ</Link></Button>
        </AuthLayout>
      )
    }
    return <AuthLayout title="Lời mời tham gia project"><ErrorState error={e} onRetry={() => preview.refetch()} /></AuthLayout>
  }

  const p = preview.data
  switch (p.status) {
    case "already_member":
      return <Navigate to={`/p/${p.projectId}`} replace />
    case "login_required":
      return (
        <AuthLayout title="Bạn được mời vào một project" description={`Lời mời gửi tới ${p.email}. Đăng nhập bằng email này để tiếp tục.`}>
          <Button asChild className="h-11 w-full sm:h-9"><Link to={loginUrl(here, p.email)}>Đăng nhập để tham gia</Link></Button>
        </AuthLayout>
      )
    case "wrong_email":
      return (
        <AuthLayout title="Sai tài khoản">
          <Alert role="alert">
            <MailWarning aria-hidden />
            <AlertDescription><p>Lời mời này gửi tới <strong>{p.maskedEmail}</strong>. Bạn đang đăng nhập bằng tài khoản khác{me.data ? ` (${me.data.email})` : ""}, nên lời mời chưa được nhận. Hãy đổi sang đúng tài khoản để tham gia hoặc từ chối.</p></AlertDescription>
          </Alert>
          <Button className="h-11 w-full sm:h-9" disabled={logout.isPending}
            onClick={() => logout.mutate(undefined, { onSettled: () => navigate(loginUrl(here), { replace: true }) })}>
            {logout.isPending && <Spinner />} Đổi tài khoản
          </Button>
        </AuthLayout>
      )
    case "ready":
      return (
        <AuthLayout title={`Tham gia “${p.projectName}”`}
          description={`${p.inviterName ? `${p.inviterName} mời bạn` : "Bạn được mời"} vào project này với vai trò ${p.role === "admin" ? "Admin" : "Member"}.`}>
          {accept.isError && (
            <Alert variant="destructive" role="alert"><AlertDescription>{errorMessage(accept.error)}</AlertDescription></Alert>
          )}
          {decline.isError && (
            <Alert variant="destructive" role="alert"><AlertDescription>{errorMessage(decline.error)}</AlertDescription></Alert>
          )}
          <Button className="h-11 w-full sm:h-9" disabled={accept.isPending || decline.isPending}
            onClick={() => accept.mutate(token, {
              onSuccess: (r) => navigate(`/p/${r.projectId}`, { replace: true }),
              onError: (e) => { if (e instanceof ApiError && e.code === "EMAIL_MISMATCH") preview.refetch() },
            })}>
            {accept.isPending && <Spinner />} Tham gia
          </Button>
          <Button variant="outline" className="h-11 w-full sm:h-9" disabled={accept.isPending || decline.isPending}
            onClick={() => { accept.reset(); decline.mutate(token) }}>
            {decline.isPending && <Spinner />} Từ chối
          </Button>
        </AuthLayout>
      )
  }
}
