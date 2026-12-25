import { lazy, Suspense } from "react"
import { createBrowserRouter, isRouteErrorResponse, useRouteError } from "react-router-dom"
import { AppShell } from "./AppShell"
import { RequireAuth } from "./RequireAuth"
import { ErrorState, LoadingState, NotFoundState } from "@/components/states"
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

// Trình sửa nặng nên chỉ tải khi mở trang sửa.
const EditorPage = lazy(() => import("@/features/editor/pages/EditorPage").then((m) => ({ default: m.EditorPage })))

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
      {
        element: <RequireAuth />,
        children: [
          { path: "/p/:projectId/d/:docId", element: <ReaderPage /> },
          { path: "/p/:projectId/d/:docId/edit", element: <Suspense fallback={<div className="p-6"><LoadingState label="Đang mở trình sửa…" /></div>}><EditorPage /></Suspense> },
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
