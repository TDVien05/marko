import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { del, get, patch, post } from "@/lib/api"
import type { Project } from "@/lib/types"

export const projectsKey = ["projects"] as const
export const projectKey = (id: string) => ["project", id] as const

export const useProjects = () => useQuery({ queryKey: projectsKey, queryFn: () => get<Project[]>("/api/projects") })
export const useProject = (id: string) => useQuery({ queryKey: projectKey(id), queryFn: () => get<Project>(`/api/projects/${id}`) })

export function useCreateProject() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { name: string; description?: string }) => post<Project>("/api/projects", v),
    onSuccess: (p) => { qc.setQueryData(projectKey(p.id), p); qc.invalidateQueries({ queryKey: projectsKey }) },
  })
}

export function useUpdateProject(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { name?: string; description?: string }) => patch<Project>(`/api/projects/${id}`, v),
    onSuccess: (p) => { qc.setQueryData(projectKey(id), p); qc.invalidateQueries({ queryKey: projectsKey }) },
  })
}

export function useDeleteProject(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (confirmName: string) => del(`/api/projects/${id}`, { confirmName }),
    onSuccess: () => { qc.removeQueries({ queryKey: projectKey(id) }); qc.invalidateQueries({ queryKey: projectsKey }) },
  })
}

export function useSetNotifications(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (emailEnabled: boolean) => patch(`/api/projects/${id}/notifications`, { emailEnabled }),
    onSuccess: (_d, emailEnabled) => qc.setQueryData<Project>(projectKey(id), (p) => (p ? { ...p, emailEnabled } : p)),
  })
}
