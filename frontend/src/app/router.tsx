import { createBrowserRouter, isRouteErrorResponse, Navigate, useLocation, useParams, useRouteError } from "react-router-dom"
import { AppShell } from "./AppShell"
import { RequireAuth } from "./RequireAuth"
import { ErrorState, NotFoundState } from "@/components/states"
import { AccountPage } from "@/features/auth/pages/AccountPage"
import { LoginPage } from "@/features/auth/pages/LoginPage"
import { VerifyPage } from "@/features/auth/pages/VerifyPage"
import { DocumentsPage } from "@/features/documents/pages/DocumentsPage"
import { InvitePage } from "@/features/invitations/pages/InvitePage"
import { PrivacyPage } from "@/features/legal/pages/PrivacyPage"
import { TermsPage } from "@/features/legal/pages/TermsPage"
import { MembersPage } from "@/features/members/pages/MembersPage"
import { ProjectLayout } from "@/features/projects/components/ProjectLayout"
import { ProjectsPage } from "@/features/projects/pages/ProjectsPage"
import { SettingsPage } from "@/features/projects/pages/SettingsPage"
import { ReaderPage } from "@/features/reader/pages/ReaderPage"

// Đường dẫn /edit cũ (đã gửi trong thông báo hay đánh dấu): editor giờ nằm ngay trên trang đọc.
function EditRedirect() {
  const { projectId = "", docId = "" } = useParams()
  const { search } = useLocation()
  return <Navigate to={`/p/${projectId}/d/${docId}${search}`} replace />
}

function RouteError() {
  const e = useRouteError()
  return (
    <div className="mx-auto max-w-xl p-6">
      {isRouteErrorResponse(e) && e.status === 404
        ? <NotFoundState />
        : <ErrorState error={e} title="Có lỗi xảy ra" onRetry={() => window.location.reload()} />}
    </div>
  )
}

export const router = createBrowserRouter([
  {
    errorElement: <RouteError />,
    children: [
      { path: "/privacy", element: <PrivacyPage /> },
      { path: "/terms", element: <TermsPage /> },
      { path: "/login", element: <LoginPage /> },
      { path: "/auth/verify", element: <VerifyPage /> },
      { path: "/invite/:token", element: <InvitePage /> },
      // Trang đọc tự xử lý khách: tài liệu mở bằng đường liên kết xem được khi chưa đăng nhập.
      { path: "/p/:projectId/d/:docId", element: <ReaderPage /> },
      { path: "/p/:projectId/d/:docId/edit", element: <EditRedirect /> },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <AppShell />,
            children: [
              { path: "/", element: <ProjectsPage /> },
              { path: "/account", element: <AccountPage /> },
              {
                path: "/p/:projectId",
                element: <ProjectLayout />,
                children: [
                  { index: true, element: <DocumentsPage /> },
                  { path: "members", element: <MembersPage /> },
                  { path: "settings", element: <SettingsPage /> },
                ],
              },
              { path: "*", element: <NotFoundState /> },
            ],
          },
        ],
      },
    ],
  },
])
