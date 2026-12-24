import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ApiError, get, post } from "@/lib/api"
import type { User } from "@/lib/types"

export const meKey = ["me"] as const

export function useMe() {
  return useQuery({
    queryKey: meKey,
    queryFn: async () => {
      try {
        return await get<User>("/api/auth/me", { silent401: true })
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null
        throw e
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  })
}

export function useAuthConfig() {
  return useQuery({ queryKey: ["auth-config"], queryFn: () => get<{ google: boolean }>("/api/auth/config"), staleTime: Infinity })
}

export function useSendMagicLink() {
  return useMutation({ mutationFn: (v: { email: string; next?: string }) => post("/api/auth/magic-link", v) })
}

export function useVerify() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { token: string; name?: string }) => post<{ user: User; next: string }>("/api/auth/verify", v),
    onSuccess: (r) => {
      qc.clear()
      qc.setQueryData(meKey, r.user)
    },
  })
}

export function useLogout() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => post("/api/auth/logout"),
    onSettled: () => {
      qc.clear()
      qc.setQueryData(meKey, null)
    },
  })
}
