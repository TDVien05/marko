import { useCallback, useState } from "react"
import { useLocation, useParams, useSearchParams } from "react-router-dom"
import { ErrorState, LoadingState, NotFoundState, QueryError } from "@/components/states"
import { useDocument } from "@/features/documents/api"
import { useThreads } from "@/features/comments/api"
import { useMe } from "@/features/auth/api"
import { useMembers } from "@/features/members/api"
import { useProject } from "@/features/projects/api"
import { Skeleton } from "@/components/ui/skeleton"
import { ApiError } from "@/lib/api"
import { ReaderView, type Pin } from "../components/ReaderView"

export function ReaderPage() {
  const { projectId = "", docId = "" } = useParams()
  const [sp, setSp] = useSearchParams()
  const loc = useLocation()
  // Bấm lại đúng thread đang có trên URL từ chuông: key của location đổi nên ReaderView mở lại thread.
  const threadNonce = (loc.state as { fromNotification?: boolean } | null)?.fromNotification ? loc.key : ""
  const me = useMe().data
  const docQ = useDocument(docId)
  const projQ = useProject(projectId)
  const membersQ = useMembers(projectId)
  const threadsQ = useThreads(docId)
  const vRaw = sp.get("v")
  const pinKey = `${docId}:${vRaw ?? ""}`
  const [pin, setPin] = useState<(Pin & { key: string }) | null>(null)
  const [pinMissing, setPinMissing] = useState<string | null>(null)

  // Version đang xem được chốt lúc mở. Version mới xuất hiện sau đó không làm đổi tài liệu đang đọc.
  if (docQ.data && pin?.key !== pinKey && pinMissing !== pinKey) {
    const versions = docQ.data.versions
    const wanted = vRaw ? versions.find((v) => String(v.number) === vRaw) : versions[0]
    // Đang tải lại (vd bấm thông báo version mới khi đang đọc bản cũ): chờ xong mới kết luận là không có.
    if (!wanted) { if (!docQ.isFetching) setPinMissing(pinKey) }
    else setPin({ key: pinKey, versionId: wanted.id, number: wanted.number, readOnly: wanted.number < docQ.data.latestVersion })
  }

  const onThreadParam = useCallback((id: string) => {
    setSp((p) => { const n = new URLSearchParams(p); n.set("thread", id); return n }, { replace: true })
  }, [setSp])

  const onVersionChange = useCallback((n: number | null) => {
    setSp((p) => { const q = new URLSearchParams(p); if (n === null) q.delete("v"); else q.set("v", String(n)); q.delete("thread"); return q })
  }, [setSp])

  const onReload = useCallback(async () => {
    await docQ.refetch()
    setPin(null) // URL có thể không đổi, nên phải bỏ chốt để nhận version mới nhất
    setSp((p) => { const q = new URLSearchParams(p); q.delete("v"); q.delete("thread"); return q })
  }, [docQ, setSp])

  const back = { backTo: `/p/${projectId}`, backLabel: "Về project" }
  const readerLoading = (
    <LoadingState label="Đang tải tài liệu…">
      <div className="flex h-14 items-center border-b px-4"><Skeleton className="h-5 w-40" /></div>
      <div className="mx-auto max-w-3xl space-y-3 p-6">
        <Skeleton className="h-8 w-2/3" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-5/6" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-2/3" />
      </div>
    </LoadingState>
  )
  const wrap = (el: React.ReactNode) => <div className="mx-auto max-w-3xl p-6">{el}</div>

  if (docQ.isPending || projQ.isPending || membersQ.isPending || !me) return readerLoading
  if (docQ.isError) return wrap(<QueryError error={docQ.error} onRetry={() => docQ.refetch()} notFound={{ title: "Không tìm thấy tài liệu", description: "Tài liệu không tồn tại hoặc bạn không có quyền xem.", ...back }} />)
  if (projQ.isError) return wrap(<QueryError error={projQ.error} onRetry={() => projQ.refetch()} />)
  if (membersQ.isError) return wrap(<ErrorState error={membersQ.error} onRetry={() => membersQ.refetch()} />)
  // Tài liệu bị xoá khi đang đọc: lần polling kế tiếp nhận 404.
  if (threadsQ.error instanceof ApiError && threadsQ.error.status === 404) {
    return wrap(<NotFoundState title="Tài liệu không còn tồn tại" description="Tài liệu này đã bị xoá." {...back} />)
  }
  if (pinMissing === pinKey) {
    return wrap(<NotFoundState title={`Không có version ${vRaw}`} description="Version này không tồn tại." backTo={`/p/${projectId}/d/${docId}`} backLabel="Xem version mới nhất" />)
  }
  if (!pin || pin.key !== pinKey) return readerLoading

  return (
    <ReaderView key={pin.versionId} project={projQ.data} doc={docQ.data} pin={pin} me={me} members={membersQ.data}
      threadsQ={threadsQ} threadParam={sp.get("thread")} threadNonce={threadNonce} onThreadParam={onThreadParam} onVersionChange={onVersionChange} onReload={onReload} />
  )
}
