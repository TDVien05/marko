import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { del, errorMessage, get, patch, upload } from "@/lib/api"
import type { Doc, DocDetail, Version, Warning } from "@/lib/types"
import { validateImage } from "./upload"
import { projectKey, projectsKey } from "@/features/projects/api"

export const documentsKey = (pid: string) => ["documents", pid] as const
export const documentKey = (id: string) => ["document", id] as const

export const useDocuments = (pid: string) => useQuery({ queryKey: documentsKey(pid), queryFn: () => get<Doc[]>(`/api/projects/${pid}/documents`) })
export const useDocument = (id: string) =>
  useQuery({ queryKey: documentKey(id), queryFn: () => get<DocDetail>(`/api/documents/${id}`), gcTime: 0, staleTime: 0 })

export const uploadDocument = (pid: string, file: File, onProgress: (r: number) => void) =>
  upload<{ document: Doc; warnings: Warning[] }>(`/api/projects/${pid}/documents`, file, onProgress)
/** `base`: version bắt đầu sửa, để server báo xung đột. Upload file thì không gửi. */
export const uploadVersion = (docId: string, file: File, onProgress: (r: number) => void, base?: string) =>
  upload<{ version: Version; warnings: Warning[] }>(`/api/documents/${docId}/versions${base ? `?base=${base}` : ""}`, file, onProgress)

export const getWarnings = (docId: string) => get<{ warnings: Warning[] }>(`/api/documents/${docId}/warnings`).then((r) => r.warnings)

/** Upload tuần tự từng ảnh. warnings là kết quả server trả ở ảnh cuối upload được, null nếu không ảnh nào lên. */
export async function addImages(docId: string, files: File[]): Promise<{ warnings: Warning[] | null; errors: string[] }> {
  let warnings: Warning[] | null = null
  const errors: string[] = []
  for (const f of files) {
    const invalid = validateImage(f)
    if (invalid) { errors.push(`${f.name}: ${invalid}`); continue }
    try {
      warnings = (await upload<{ warnings: Warning[] }>(`/api/documents/${docId}/images`, f, () => {})).warnings
    } catch (e) {
      errors.push(`${f.name}: ${errorMessage(e)}`)
    }
  }
  return { warnings, errors }
}

export function useInvalidateDocs(pid: string) {
  const qc = useQueryClient()
  return () => {
    qc.invalidateQueries({ queryKey: documentsKey(pid) })
    qc.invalidateQueries({ queryKey: projectKey(pid) })
    qc.invalidateQueries({ queryKey: projectsKey })
    qc.invalidateQueries({ queryKey: ["document"] }) // vai trò và version của tài liệu đang mở
  }
}

export function useRenameDocument(pid: string) {
  const invalidate = useInvalidateDocs(pid)
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { id: string; title: string }) => patch<Doc>(`/api/documents/${v.id}`, { title: v.title }),
    onSuccess: (d) => { qc.invalidateQueries({ queryKey: documentKey(d.id) }); invalidate() },
  })
}

export function useDeleteDocument(pid: string) {
  const invalidate = useInvalidateDocs(pid)
  return useMutation({ mutationFn: (id: string) => del(`/api/documents/${id}`), onSuccess: invalidate })
}
