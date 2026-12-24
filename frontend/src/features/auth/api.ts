import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ApiError, del, get, patch, post } from "@/lib/api"
import type { AccountDeletion, User } from "@/lib/types"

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

export const accountDeletionKey = ["account-deletion"] as const

export function useUpdateMe() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => patch<User>("/api/auth/me", { name }),
    onSuccess: (u) => {
      qc.setQueryData(meKey, u)
      qc.invalidateQueries()
    },
  })
}

/** Không dùng cache: danh sách project bị xoá phải mới nhất lúc người dùng xác nhận. */
export const useAccountDeletion = (enabled: boolean) =>
  useQuery({ queryKey: accountDeletionKey, queryFn: () => get<AccountDeletion>("/api/auth/me/deletion"), enabled, staleTime: 0, gcTime: 0, retry: false })

export const useDeleteAccount = () =>
  useMutation({ mutationFn: (v: { confirmEmail: string; deletingIds: string[] }) => del("/api/auth/me", v) })
