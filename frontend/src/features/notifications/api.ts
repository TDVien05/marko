import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { get, post } from "@/lib/api"
import type { NotificationList } from "@/lib/types"

export const notificationsKey = ["notifications"] as const

export const useNotifications = (enabled = true) =>
  useQuery({
    enabled,
    queryKey: notificationsKey,
    queryFn: () => get<NotificationList>("/api/notifications"),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  })

/** Không cập nhật lạc quan: rollback khi lỗi sẽ làm effect đánh dấu chạy lặp. */
export function useMarkRead() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { ids: string[] } | { upTo: string }) => post("/api/notifications/read", v),
    onSuccess: () => qc.invalidateQueries({ queryKey: notificationsKey }),
  })
}
