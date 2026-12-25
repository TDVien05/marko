import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { del, get, post } from "@/lib/api"
import type { InvitePreview, InviteResult, Invitation, MyInvitation, Role } from "@/lib/types"
import { projectsKey } from "@/features/projects/api"

export const invitationsKey = (pid: string) => ["invitations", pid] as const

export const useInvitations = (pid: string, enabled: boolean) =>
  useQuery({ queryKey: invitationsKey(pid), queryFn: () => get<Invitation[]>(`/api/projects/${pid}/invitations`), enabled, refetchInterval: 15_000 })

export function useInvite(pid: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { emails: string[]; role: Role }) => post<{ results: InviteResult[] }>(`/api/projects/${pid}/invitations`, v),
    onSettled: () => qc.invalidateQueries({ queryKey: invitationsKey(pid) }),
  })
}

export function useResendInvitation(pid: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => post<Invitation>(`/api/invitations/${id}/resend`),
    onSettled: () => qc.invalidateQueries({ queryKey: invitationsKey(pid) }),
  })
}

export function useRevokeInvitation(pid: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => del(`/api/invitations/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: invitationsKey(pid) }),
  })
}

export const useInvitePreview = (token: string, userKey: string | null) =>
  useQuery({
    queryKey: ["invite-preview", token, userKey],
    queryFn: () => post<InvitePreview>("/api/invitations/preview", { token }, { silent401: true }),
    retry: false,
    staleTime: 0,
  })

export function useAcceptInvitation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (token: string) => post<{ projectId: string }>("/api/invitations/accept", { token }),
    onSuccess: () => qc.invalidateQueries({ queryKey: projectsKey }),
  })
}

export function useDeclineInvitation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (token: string) => post<void>("/api/invitations/decline", { token }),
    onSuccess: () => qc.invalidateQueries({ queryKey: myInvitationsKey }),
  })
}

export const myInvitationsKey = ["my-invitations"] as const

export const useMyInvitations = () => useQuery({ queryKey: myInvitationsKey, queryFn: () => get<MyInvitation[]>("/api/invitations") })

export function useAcceptMyInvitation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => post<{ projectId: string }>(`/api/invitations/${id}/accept`),
    onSuccess: () => qc.invalidateQueries({ queryKey: projectsKey }),
    onSettled: () => qc.invalidateQueries({ queryKey: myInvitationsKey }),
  })
}

export function useDeclineMyInvitation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => post<void>(`/api/invitations/${id}/decline`),
    onSettled: () => qc.invalidateQueries({ queryKey: myInvitationsKey }),
  })
}
