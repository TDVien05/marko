import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { ApiError, del, get, patch, post } from "@/lib/api"
import type { Anchor, Comment, Thread, ThreadsResponse } from "@/lib/types"

export const threadsKey = (docId: string) => ["threads", docId] as const

export function useThreads(docId: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: threadsKey(docId),
    queryFn: () => get<ThreadsResponse>(`/api/documents/${docId}/threads`),
    // Poll 10 giây, chỉ khi tab đang hiển thị. Thêm refetch khi tab lấy lại focus.
    refetchInterval: () => (document.visibilityState === "visible" ? 10_000 : false),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
    staleTime: 0,
    retry: (n, e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && n < 2,
  })
}

function update(qc: QueryClient, docId: string, fn: (threads: Thread[]) => Thread[]) {
  qc.setQueryData<ThreadsResponse>(threadsKey(docId), (cur) => (cur ? { ...cur, threads: fn(cur.threads) } : cur))
}

export type NewThreadInput = { id: string; commentId: string; versionId: string; anchor: Anchor | null; body: string; mentionIds: string[] }

export function useCreateThread(docId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: NewThreadInput) => post<Thread>(`/api/documents/${docId}/threads`, v),
    onSuccess: (t) => update(qc, docId, (list) => (list.some((x) => x.id === t.id) ? list.map((x) => (x.id === t.id ? t : x)) : [...list, t])),
  })
}

export function useReply(docId: string, threadId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { id: string; body: string; mentionIds: string[] }) => post<Comment>(`/api/threads/${threadId}/comments`, v),
    onSuccess: (c) => update(qc, docId, (list) => list.map((t) => t.id !== threadId ? t : {
      ...t, resolvedAt: null, resolvedBy: null,
      comments: t.comments.some((x) => x.id === c.id) ? t.comments : [...t.comments, c],
    })),
  })
}

export function useEditComment(docId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { id: string; body: string; mentionIds: string[] }) => patch<Comment>(`/api/comments/${v.id}`, { body: v.body, mentionIds: v.mentionIds }),
    onSuccess: (c) => update(qc, docId, (list) => list.map((t) => ({ ...t, comments: t.comments.map((x) => (x.id === c.id ? c : x)) }))),
  })
}

export function useDeleteComment(docId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => del(`/api/comments/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: threadsKey(docId) }),
  })
}

export function useResolveThread(docId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { id: string; resolved: boolean }) => patch<Thread>(`/api/threads/${v.id}`, { resolved: v.resolved }),
    onSuccess: (t) => update(qc, docId, (list) => list.map((x) => (x.id === t.id ? t : x))),
  })
}
