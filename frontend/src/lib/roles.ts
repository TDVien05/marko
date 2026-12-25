import type { DocRole } from "./types"

const RANK: Record<DocRole, number> = { viewer: 1, commenter: 2, editor: 3, owner: 4 }

/** Vai trò trên một tài liệu: viewer < commenter < editor < owner. */
export const atLeast = (role: DocRole, min: DocRole) => RANK[role] >= RANK[min]
