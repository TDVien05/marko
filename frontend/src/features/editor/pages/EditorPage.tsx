import { useState } from "react"
import { useParams } from "react-router-dom"
import { LoadingState, NotFoundState, QueryError } from "@/components/states"
import { useMe } from "@/features/auth/api"
import { useDocument } from "@/features/documents/api"
import { useProject } from "@/features/projects/api"
import type { DocDetail, User } from "@/lib/types"
import { useVersionText } from "../api"
import { EditorView } from "../components/EditorView"
import { clearEditDraft, loadEditDraft } from "../lib/draft"

const wrap = (el: React.ReactNode) => <div className="mx-auto max-w-3xl p-6">{el}</div>

export function EditorPage() {
  const { projectId = "", docId = "" } = useParams()
  const me = useMe().data
  const docQ = useDocument(docId)
  const projQ = useProject(projectId)
  const [round, setRound] = useState(0)

  const back = { backTo: `/p/${projectId}/d/${docId}`, backLabel: "Về tài liệu" }
  if (docQ.isPending || projQ.isPending || !me) return wrap(<LoadingState label="Đang mở trình sửa…" />)
  // Đang sửa mà lần tải lại sau đó lỗi thì vẫn giữ trình sửa.
  if (!docQ.data) return wrap(<QueryError error={docQ.error} onRetry={() => docQ.refetch()} notFound={{ title: "Không tìm thấy tài liệu", description: "Tài liệu không tồn tại hoặc bạn không có quyền xem." }} />)
  if (!projQ.data) return wrap(<QueryError error={projQ.error} onRetry={() => projQ.refetch()} />)
  if (projQ.data.role !== "admin") return wrap(<NotFoundState title="Bạn không sửa được tài liệu này" description="Chỉ admin của project sửa trực tiếp. Bạn có thể góp ý bằng comment." {...back} />)
  if (docQ.data.format !== "markdown") return wrap(<NotFoundState title="Chưa sửa được file HTML trên web" description="Hãy sửa file rồi upload thành version mới." {...back} />)

  return (
    <Session key={`${docId}:${round}`} doc={docQ.data} me={me}
      reload={async () => {
        const r = await docQ.refetch()
        if (!r.data || r.error) throw r.error
        return r.data
      }}
      onRestart={() => setRound((n) => n + 1)} />
  )
}

/** Một lần sửa: chốt version bắt đầu và nội dung lúc mở. Version mới xuất hiện sau đó không đổi nội dung đang sửa. */
function Session({ doc, me, reload, onRestart }: { doc: DocDetail; me: User; reload: () => Promise<DocDetail>; onRestart: () => void }) {
  const [start] = useState(() => {
    const draft = loadEditDraft(me.id, doc.id)
    const base = doc.versions.find((v) => v.id === draft?.baseVersionId)
    return draft && base ? { base, draft: draft.content } : { base: doc.versions[0], draft: null }
  })
  const textQ = useVersionText(start.draft === null ? start.base.id : undefined)
  const content = start.draft ?? textQ.data
  if (content === undefined) {
    return wrap(textQ.isError
      ? <QueryError error={textQ.error} onRetry={() => textQ.refetch()} />
      : <LoadingState label="Đang mở trình sửa…" />)
  }
  return (
    <EditorView doc={doc} me={me} base={start.base} content={content} fromDraft={start.draft !== null}
      reloadLatest={async () => (await reload()).versions[0]}
      onRestart={() => { clearEditDraft(me.id, doc.id); void reload().then(onRestart, onRestart) }} />
  )
}
