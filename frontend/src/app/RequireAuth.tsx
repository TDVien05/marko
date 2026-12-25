import { Navigate, Outlet, useLocation } from "react-router-dom"
import { LoadingState, ErrorState } from "@/components/states"
import { useMe } from "@/features/auth/api"
import { HomePage } from "@/features/legal/pages/HomePage"
import { loginUrl } from "@/lib/next"

export function RequireAuth() {
  const me = useMe()
  const loc = useLocation()
  if (me.isPending) return <div className="mx-auto max-w-6xl p-6"><LoadingState label="Đang kiểm tra đăng nhập…" /></div>
  if (me.isError) return <div className="mx-auto max-w-6xl p-6"><ErrorState error={me.error} onRetry={() => me.refetch()} /></div>
  if (!me.data && loc.pathname === "/") return <HomePage />
  if (!me.data) return <Navigate to={loginUrl(loc.pathname + loc.search + loc.hash)} replace />
  return <Outlet />
}
