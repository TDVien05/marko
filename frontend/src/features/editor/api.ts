import { useQuery } from "@tanstack/react-query"
import { getText, upload } from "@/lib/api"
import type { Warning } from "@/lib/types"

/** Nội dung của một version không bao giờ đổi. */
export const useVersionText = (versionId: string | undefined) =>
  useQuery({ queryKey: ["version-text", versionId], queryFn: () => getText(`/api/versions/${versionId}/download`), enabled: !!versionId, staleTime: Infinity, gcTime: 0 })

export const createPreview = (docId: string, file: File, mode: "view" | "edit" = "view") =>
  upload<{ id: string; warnings: Warning[]; regions?: string[] }>(`/api/documents/${docId}/preview?mode=${mode}`, file, () => {})
