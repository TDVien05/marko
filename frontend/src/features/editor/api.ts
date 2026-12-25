import { useQuery } from "@tanstack/react-query"
import { getText, upload } from "@/lib/api"
import type { Warning } from "@/lib/types"
import { parseRendered } from "./lib/rendered"

/** Nội dung của một version không bao giờ đổi. */
export const useVersionText = (versionId: string | undefined) =>
  useQuery({ queryKey: ["version-text", versionId], queryFn: () => getText(`/api/versions/${versionId}/download`), enabled: !!versionId, staleTime: Infinity, gcTime: 0 })

export const createPreview = (docId: string, file: File, mode: "view" | "edit" = "view") =>
  upload<{ id: string; warnings: Warning[]; regions?: string[] }>(`/api/documents/${docId}/preview?mode=${mode}`, file, () => {})

/** Bản render đã lưu của một version, đọc để lấy chữ (gắn comment) và ảnh. Lỗi thì trình sửa vẫn dùng được, chỉ không comment được theo đoạn. */
export const useVersionRender = (versionId: string | undefined) =>
  useQuery({
    queryKey: ["version-render", versionId],
    queryFn: async () => parseRendered(versionId!, await getText(`/api/versions/${versionId}/render`)),
    enabled: !!versionId, staleTime: Infinity, gcTime: 0, retry: false,
    retryOnMount: false, // hai nơi cùng dùng: tải lại khi mount sẽ đưa query về pending, gỡ trình sửa rồi lặp mãi
  })
