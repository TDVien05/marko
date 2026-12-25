import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { del, get, patch } from "@/lib/api"
import type { Member, Role } from "@/lib/types"
import { projectKey, projectsKey } from "@/features/projects/api"

export const membersKey = (pid: string) => ["members", pid] as const

export const useMembers = (pid: string) => useQuery({ queryKey: membersKey(pid), queryFn: () => get<Member[]>(`/api/projects/${pid}/members`), refetchInterval: 15_000 })

export function useChangeRole(pid: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { userId: string; role: Role }) => patch<Member>(`/api/projects/${pid}/members/${v.userId}`, { role: v.role }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: membersKey(pid) }); qc.invalidateQueries({ queryKey: projectKey(pid) }) },
  })
}

export function useRemoveMember(pid: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (userId: string) => del(`/api/projects/${pid}/members/${userId}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: membersKey(pid) }); qc.invalidateQueries({ queryKey: projectKey(pid) }); qc.invalidateQueries({ queryKey: projectsKey }) },
  })
}
