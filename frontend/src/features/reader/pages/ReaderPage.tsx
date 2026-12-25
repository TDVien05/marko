import { useCallback, useEffect, useRef, useState } from "react"
import { Navigate, useLocation, useParams, useSearchParams } from "react-router-dom"
import { ErrorState, LoadingState, NotFoundState, QueryError } from "@/components/states"
import { useDocument } from "@/features/documents/api"
import { useThreads } from "@/features/comments/api"
import { useMe } from "@/features/auth/api"
import { useDocPeople } from "@/features/sharing/api"
import { Skeleton } from "@/components/ui/skeleton"
import { ApiError } from "@/lib/api"
import { loginUrl } from "@/lib/next"
import { atLeast } from "@/lib/roles"
import type { Version } from "@/lib/types"
import { ReaderView, type Pin } from "../components/ReaderView"

const isStatus = (e: unknown, ...codes: number[]) => e instanceof ApiError && codes.includes(e.status)

export function ReaderPage() {
  const { projectId = "", docId = "" } = useParams()
  const [sp, setSp] = useSearchParams()
  const loc = useLocation()
  // Bấm lại đúng thread đang có trên URL từ chuông: key của location đổi nên ReaderView mở lại thread.
  const threadNonce = (loc.state as { fromNotification?: boolean } | null)?.fromNotification ? loc.key : ""
  const meQ = useMe()
  const me = meQ.data ?? null
  const docQ = useDocument(docId)
  const { refetch: refetchDoc } = docQ
  const doc = docQ.data
  // Thread và danh sách người nhắc được chỉ dành cho người bình luận được; viewer và khách không gọi.
  const canThreads = !!me && !!doc && atLeast(doc.role, "commenter")
  const threadsQ = useThreads(docId, canThreads)
  const peopleQ = useDocPeople(docId, canThreads)
  const vRaw = sp.get("v")
  const [nonce, setNonce] = useState(0)
  const pinKey = `${docId}:${vRaw ?? ""}`
  const [pin, setPin] = useState<(Pin & { key: string }) | null>(null)
  const [pinMissing, setPinMissing] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const hadMe = useRef(false)
  useEffect(() => { if (me) hadMe.current = true }, [me])

  // Thread báo 403 hoặc 404: quyền có thể vừa đổi, nên tải lại tài liệu một lần rồi theo kết quả đó.
  const threadError = threadsQ.error
  const checkedError = useRef<unknown>(null)
  useEffect(() => {
    if (!isStatus(threadError, 403, 404) || checkedError.current === threadError) return
    checkedError.current = threadError
    void refetchDoc()
  }, [threadError, refetchDoc])

  // Version đang xem được chốt lúc mở. Version mới xuất hiện sau đó không làm đổi tài liệu đang đọc.
  if (doc && pin?.key !== pinKey && pinMissing !== pinKey) {
    const wanted = vRaw ? doc.versions.find((v) => String(v.number) === vRaw) : doc.versions[0]
    // Đang tải lại (vd bấm thông báo version mới khi đang đọc bản cũ): chờ xong mới kết luận là không có.
    if (!wanted) { if (!docQ.isFetching) setPinMissing(pinKey) }
    else setPin({ key: pinKey, versionId: wanted.id, number: wanted.number, readOnly: wanted.number < doc.latestVersion })
  }

  const onThreadParam = useCallback((id: string) => {
    setSp((p) => { const n = new URLSearchParams(p); n.set("thread", id); return n }, { replace: true })
  }, [setSp])

  const onVersionChange = useCallback((n: number | null) => {
    setSp((p) => { const q = new URLSearchParams(p); if (n === null) q.delete("v"); else q.set("v", String(n)); q.delete("thread"); return q })
  }, [setSp])

  const onReload = useCallback(async () => {
    await refetchDoc()
    setPin(null) // URL có thể không đổi, nên phải bỏ chốt để nhận version mới nhất
    setNonce((n) => n + 1) // dựng lại trang đọc, kể cả khi URL không đổi
    setSp((p) => { const q = new URLSearchParams(p); q.delete("v"); q.delete("thread"); return q })
  }, [refetchDoc, setSp])

  const onRefetch = useCallback(async () => {
    const r = await refetchDoc()
    if (!r.data || r.error) throw r.error
    return r.data
  }, [refetchDoc])

  // Lưu tại chỗ xong: chuyển "version đang xem" sang version vừa lưu mà không dựng lại trang (con trỏ và undo còn nguyên).
  const refetchThreads = threadsQ.refetch
  const onSaved = useCallback(async (v: Version) => {
    await refetchDoc()
    setPin((p) => (p ? { ...p, versionId: v.id, number: v.number, readOnly: false } : p))
    if (canThreads) void refetchThreads()
  }, [refetchDoc, refetchThreads, canThreads])

  const wrap = (el: React.ReactNode) => <div className="mx-auto max-w-3xl p-6">{el}</div>
  const loginHere = <Navigate to={loginUrl(loc.pathname + loc.search)} replace />
  const readerLoading = (
    <LoadingState label="Đang tải tài liệu…">
      <div className="flex h-14 items-center border-b px-4"><Skeleton className="h-5 w-40" /></div>
      <div className="mx-auto max-w-3xl space-y-3 p-6">
        <Skeleton className="h-8 w-2/3" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-5/6" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-2/3" />
      </div>
    </LoadingState>
  )

  if (meQ.isPending || docQ.isPending) return readerLoading
  if (meQ.isError) return wrap(<ErrorState error={meQ.error} onRetry={() => meQ.refetch()} />)
  // Hết phiên giữa chừng: đăng nhập lại, kể cả khi tài liệu xem được bằng link. Chữ đang sửa đã nằm trong bản nháp.
  if (hadMe.current && !me) return loginHere
  if (docQ.isError && isStatus(docQ.error, 401)) return loginHere

  const notFound = (title: string, description: string) => wrap(<NotFoundState title={title} description={description} />)
  // Tài liệu biến mất khi đang đọc: vẫn còn chữ chưa lưu thì giữ trình sửa, không thì báo.
  const lost = !!doc && docQ.isError && isStatus(docQ.error, 404, 403)
  if (!doc) {
    if (isStatus(docQ.error, 404, 403)) {
      return notFound("Không tìm thấy tài liệu", me
        ? `Tài liệu không tồn tại hoặc chưa được chia sẻ với ${me.email}. Nếu bạn được mời qua email khác, hãy đăng nhập bằng email đó.`
        : "Tài liệu không tồn tại hoặc đường liên kết không còn hiệu lực.")
    }
    return wrap(<QueryError error={docQ.error} onRetry={() => docQ.refetch()} />)
  }
  if (lost && !dirty) return notFound("Tài liệu không còn tồn tại", "Tài liệu đã bị xoá hoặc không còn được chia sẻ với bạn.")
  if (pinMissing === pinKey) {
    return wrap(<NotFoundState title={`Không có version ${vRaw}`} description="Version này không tồn tại." backTo={`/p/${projectId}/d/${docId}`} backLabel="Xem version mới nhất" />)
  }
  if (!pin || pin.key !== pinKey) return readerLoading

  return (
    <ReaderView key={`${docId}:${vRaw ?? ""}:${nonce}`} doc={lost ? { ...doc, role: "viewer", canShare: false } : doc} pin={pin} me={me} people={peopleQ.data ?? []}
      threadsQ={threadsQ} threadParam={sp.get("thread")} threadNonce={threadNonce} onThreadParam={onThreadParam} onVersionChange={onVersionChange}
      onReload={onReload} onRefetch={onRefetch} onSaved={onSaved} onDirty={setDirty} />
  )
}
