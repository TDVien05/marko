import { useState } from "react"
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Hint } from "@/components/Hint"
import { PersonAvatar } from "@/components/PersonAvatar"
import { errorMessage } from "@/lib/api"
import { formatDateTime, formatRelative } from "@/lib/format"
import type { Comment, Member } from "@/lib/types"
import { useDeleteComment, useEditComment } from "../api"
import { activeMentionIds, type MentionRef } from "../lib/drafts"
import { CommentBody } from "./CommentBody"
import { Composer } from "./Composer"

type Props = { comment: Comment; docId: string; members: Member[]; meId: string; isAdmin: boolean; readOnly: boolean }

export function CommentItem({ comment, docId, members, meId, isAdmin, readOnly }: Props) {
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [text, setText] = useState(comment.body)
  const [mentions, setMentions] = useState<MentionRef[]>(comment.mentions.map((m) => ({ id: m.id, name: m.name })))
  const edit = useEditComment(docId)
  const del = useDeleteComment(docId)
  const isOwn = comment.author?.id === meId
  const name = comment.author?.name ?? "Người dùng đã xoá"

  if (comment.deleted) {
    return <Item variant="muted" size="sm" className="px-3 py-2"><ItemContent><ItemDescription className="italic">Comment đã bị xoá</ItemDescription></ItemContent></Item>
  }

  const save = () => {
    edit.mutate({ id: comment.id, body: text.trim(), mentionIds: activeMentionIds(text, mentions) }, {
      onSuccess: () => { setEditing(false); toast.success("Đã sửa comment") },
    })
  }

  return (
    <Item size="sm" className="flex-nowrap items-start gap-2 p-0">
      <ItemMedia className="mt-0.5"><PersonAvatar name={name} url={comment.author?.avatarUrl} className="size-7" /></ItemMedia>
      <ItemContent className="min-w-0 gap-1">
        <ItemTitle className="w-full min-w-0 flex-wrap gap-x-1.5 text-xs">
          <span className="font-medium text-foreground">{name}</span>
          <Hint text={formatDateTime(comment.createdAt)}><time dateTime={comment.createdAt} className="font-normal text-muted-foreground">{formatRelative(comment.createdAt)}</time></Hint>
          {comment.editedAt && <Hint text={formatDateTime(comment.editedAt)}><span className="font-normal text-muted-foreground">· đã sửa</span></Hint>}
        </ItemTitle>
        {editing ? (
          <Composer label="Sửa comment" value={text} mentions={mentions} members={members} autoFocus submitLabel="Lưu"
            onChange={(t, m) => { setText(t); setMentions(m) }} onSubmit={save} onCancel={() => { setEditing(false); edit.reset() }}
            submitting={edit.isPending} error={edit.isError ? errorMessage(edit.error) : null} />
        ) : <CommentBody body={comment.body} mentions={comment.mentions} />}
      </ItemContent>
      {!readOnly && (isOwn || isAdmin) && !editing && (
        <ItemActions className="-mt-1 -mr-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" className="size-11 lg:size-8" aria-label={`Hành động cho comment của ${name}`}><MoreHorizontal aria-hidden /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {isOwn && <DropdownMenuItem onSelect={() => { setText(comment.body); setEditing(true) }}><Pencil aria-hidden /> Sửa</DropdownMenuItem>}
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}><Trash2 aria-hidden /> Xoá</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </ItemActions>
      )}
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xoá comment này?</AlertDialogTitle>
            <AlertDialogDescription>Nội dung bị xoá hẳn và không khôi phục được. Nếu đây là comment duy nhất, cả thread sẽ biến mất.</AlertDialogDescription>
          </AlertDialogHeader>
          {del.isError && <FieldError>{errorMessage(del.error)}</FieldError>}
          <AlertDialogFooter>
            <AlertDialogCancel>Huỷ</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={del.isPending} onClick={(e) => {
              e.preventDefault()
              del.mutate(comment.id, { onSuccess: () => { setConfirmDelete(false); toast.success("Đã xoá comment") } })
            }}>Xoá</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Item>
  )
}
