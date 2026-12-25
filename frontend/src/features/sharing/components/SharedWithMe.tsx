import { Link } from "react-router-dom"
import { formatRelative } from "@/lib/format"
import type { DocRole } from "@/lib/types"
import { useSharedDocs } from "../api"

const roleText: Record<DocRole, string> = { viewer: "người xem", commenter: "người bình luận", editor: "người chỉnh sửa", owner: "admin" }

/** Tài liệu người khác mời xem. Trống hoặc lỗi thì ẩn, không chặn danh sách project. */
export function SharedWithMe() {
  const q = useSharedDocs()
  if (!q.data || q.data.length === 0) return null
  return (
    <section aria-labelledby="shared-h" className="mt-8 space-y-3">
      <h2 id="shared-h" className="text-lg font-medium">Được chia sẻ với tôi</h2>
      <ul className="divide-y rounded-xl border bg-card">
        {q.data.map((d) => (
          <li key={d.id} className="px-5 py-3">
            <Link to={`/p/${d.projectId}/d/${d.id}`} className="font-medium break-words underline-offset-4 hover:underline">{d.title}</Link>
            <p className="text-sm text-muted-foreground">{d.sharedBy?.name ?? "Ai đó"} chia sẻ · {roleText[d.role]} · cập nhật {formatRelative(d.updatedAt)}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}
