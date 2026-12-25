import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { del, get, patch, post } from "@/lib/api"
import type { LinkRole, Person, Share, ShareResult, ShareRole, SharedDoc, Sharing } from "@/lib/types"
import { documentKey } from "@/features/documents/api"

export const sharingKey = (docId: string) => ["sharing", docId] as const
export const peopleKey = (docId: string) => ["people", docId] as const
export const sharedDocsKey = ["shared-docs"] as const

export const useSharing = (docId: string, enabled: boolean) =>
  useQuery({ queryKey: sharingKey(docId), queryFn: () => get<Sharing>(`/api/documents/${docId}/sharing`), enabled, gcTime: 0, staleTime: 0, retry: false })

/** Người có thể được nhắc @ trong tài liệu: thành viên project và người được mời đã có tài khoản. */
export const useDocPeople = (docId: string, enabled: boolean) =>
  useQuery({ queryKey: peopleKey(docId), queryFn: () => get<Person[]>(`/api/documents/${docId}/people`), enabled, staleTime: 30_000 })

export const useSharedDocs = () => useQuery({ queryKey: sharedDocsKey, queryFn: () => get<SharedDoc[]>("/api/documents/shared") })

/** Mọi thay đổi chia sẻ đều làm đổi vai trò thực, nên tải lại cả tài liệu và danh sách người nhắc được. */
function useAfterShare(docId: string) {
  const qc = useQueryClient()
  return () => {
    qc.invalidateQueries({ queryKey: sharingKey(docId) })
    qc.invalidateQueries({ queryKey: documentKey(docId) })
    qc.invalidateQueries({ queryKey: peopleKey(docId) })
  }
}

export function useAddShares(docId: string) {
  const after = useAfterShare(docId)
  return useMutation({
    mutationFn: (v: { emails: string[]; role: ShareRole }) => post<{ results: ShareResult[] }>(`/api/documents/${docId}/shares`, v),
    onSuccess: after,
  })
}

export function useSetShareRole(docId: string) {
  const after = useAfterShare(docId)
  return useMutation({ mutationFn: (v: { email: string; role: ShareRole }) => patch<Share>(`/api/documents/${docId}/shares`, v), onSuccess: after })
}

export function useRemoveShare(docId: string) {
  const after = useAfterShare(docId)
  return useMutation({ mutationFn: (email: string) => del(`/api/documents/${docId}/shares`, { email }), onSuccess: after })
}

export function useSetLink(docId: string) {
  const after = useAfterShare(docId)
  return useMutation({ mutationFn: (role: LinkRole) => patch<{ linkRole: LinkRole }>(`/api/documents/${docId}/link`, { role }), onSuccess: after })
}
