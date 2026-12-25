import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { Button } from "@/components/ui/button"
import { Command, CommandGroup, CommandItem, CommandList } from "@/components/ui/command"
import { InputGroup, InputGroupAddon, InputGroupText, InputGroupTextarea } from "@/components/ui/input-group"
import { FieldError } from "@/components/ui/field"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"
import { PersonAvatar } from "@/components/PersonAvatar"
import { codePointLength } from "@/lib/format"
import type { Member } from "@/lib/types"
import type { MentionRef } from "../lib/drafts"

export const MAX_BODY = 5000

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase()

type Trigger = { start: number; query: string }

type Props = {
  label: string
  value: string
  mentions: MentionRef[]
  onChange: (text: string, mentions: MentionRef[]) => void
  members: Member[]
  onSubmit: () => void
  onCancel?: () => void
  submitting?: boolean
  error?: string | null
  submitLabel?: string
  autoFocus?: boolean
  placeholder?: string
}

export function Composer({ label, value, mentions, onChange, members, onSubmit, onCancel, submitting, error, submitLabel = "Gửi", autoFocus, placeholder }: Props) {
  const uid = useId()
  const ref = useRef<HTMLTextAreaElement>(null)
  const composing = useRef(false)
  const pendingCaret = useRef<number | null>(null)
  const [trigger, setTrigger] = useState<Trigger | null>(null)
  const [active, setActive] = useState(0)
  // cmdk tự đặt id cho list và item, nên đọc id thật từ DOM để combobox trỏ đúng (aria-controls, aria-activedescendant).
  const [listEl, setListEl] = useState<HTMLDivElement | null>(null)
  const [optionId, setOptionId] = useState<string | undefined>()

  const count = codePointLength(value.trim())
  const tooLong = count > MAX_BODY
  const valid = count >= 1 && !tooLong
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

  const candidates = useMemo(() => {
    if (!trigger) return []
    const q = fold(trigger.query)
    return members.filter((m) => fold(m.name).includes(q) || fold(m.email.split("@")[0]).startsWith(q)).slice(0, 8)
  }, [trigger, members])
  const open = trigger !== null && candidates.length > 0 && !submitting

  useLayoutEffect(() => {
    if (pendingCaret.current !== null && ref.current) {
      ref.current.setSelectionRange(pendingCaret.current, pendingCaret.current)
      pendingCaret.current = null
    }
  })
  useLayoutEffect(() => {
    const id = candidates[active]?.id
    const el = open && listEl && id ? listEl.querySelector<HTMLElement>(`[cmdk-item][data-value="${CSS.escape(id)}"]`) : null
    setOptionId(el?.id || undefined)
    el?.scrollIntoView({ block: "nearest" })
  }, [open, listEl, candidates, active])
  useEffect(() => { if (autoFocus) ref.current?.focus() }, [autoFocus])
  useEffect(() => { setActive(0) }, [trigger?.query])

  function detect(el: HTMLTextAreaElement) {
    if (composing.current) return
    const pos = el.selectionStart ?? 0
    const before = el.value.slice(0, pos)
    const at = before.lastIndexOf("@")
    if (at < 0 || (at > 0 && !/\s/.test(before[at - 1]))) return setTrigger(null)
    const query = before.slice(at + 1)
    if (query.includes("\n") || query.length > 30 || /^\s/.test(query)) return setTrigger(null)
    setTrigger({ start: at, query })
  }

  function pick(m: Member) {
    if (submitting || !trigger || !ref.current) return
    const pos = ref.current.selectionStart ?? value.length
    const insert = `@${m.name} `
    const next = value.slice(0, trigger.start) + insert + value.slice(pos)
    pendingCaret.current = trigger.start + insert.length
    onChange(next, mentions.some((x) => x.id === m.id) ? mentions : [...mentions, { id: m.id, name: m.name }])
    setTrigger(null)
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault()
      if (valid && !submitting) onSubmit()
      return
    }
    if (!open) return
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (a + 1) % candidates.length) }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (a - 1 + candidates.length) % candidates.length) }
    else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); pick(candidates[active]) }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setTrigger(null) }
  }

  return (
    <div data-slot="composer" className="flex flex-col gap-2">
      <Popover open={open}>
        <PopoverAnchor asChild>
          <InputGroup>
            <InputGroupTextarea
              ref={ref}
              aria-label={label}
              value={value}
              readOnly={submitting}
              placeholder={placeholder ?? "Viết comment… Gõ @ để nhắc thành viên"}
              rows={3}
              className="min-h-20"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={open}
              aria-controls={open ? listEl?.id : undefined}
              aria-activedescendant={open ? optionId : undefined}
              aria-invalid={tooLong || undefined}
              aria-describedby={`${uid}-hint`}
              onChange={(e) => { onChange(e.target.value, mentions); detect(e.target) }}
              onKeyUp={(e) => { if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) detect(e.currentTarget) }}
              onClick={(e) => detect(e.currentTarget)}
              onBlur={() => setTrigger(null)}
              onCompositionStart={() => { composing.current = true }}
              onCompositionEnd={(e) => { composing.current = false; detect(e.currentTarget) }}
              onKeyDown={onKeyDown}
            />
            <InputGroupAddon align="block-end" className="flex-wrap justify-between gap-2">
              <InputGroupText id={`${uid}-hint`} className={cn("flex-wrap text-xs", tooLong && "text-destructive")}>
                {count}/{MAX_BODY}{tooLong ? ". Quá dài" : ""} · <KbdGroup><Kbd>{isMac ? "⌘" : "Ctrl"}</Kbd>+<Kbd>Enter</Kbd></KbdGroup> để gửi
              </InputGroupText>
              <div className="ml-auto flex gap-2">
                {onCancel && <Button type="button" variant="ghost" size="sm" className="h-9" onClick={onCancel} disabled={submitting}>Huỷ</Button>}
                <Button type="button" size="sm" className="h-9" onClick={onSubmit} disabled={!valid || submitting}>
                  {submitting && <Spinner />}{error ? "Thử lại" : submitLabel}
                </Button>
              </div>
            </InputGroupAddon>
          </InputGroup>
        </PopoverAnchor>
        <PopoverContent
          align="start" sideOffset={4} className="w-72 p-1"
          // Giữ focus ở textarea khi bấm vào gợi ý.
          onMouseDown={(e) => e.preventDefault()}
          onOpenAutoFocus={(e) => e.preventDefault()} onCloseAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => { if (e.target === ref.current) e.preventDefault() }}
        >
          <Command shouldFilter={false} value={candidates[active]?.id ?? ""}
            onValueChange={(v) => { const i = candidates.findIndex((m) => m.id === v); if (i >= 0) setActive(i) }}>
            <CommandList ref={setListEl} label="Gợi ý thành viên" className="max-h-60">
              <CommandGroup>
                {candidates.map((m) => (
                  <CommandItem key={m.id} value={m.id} onSelect={() => pick(m)} className="min-h-11 cursor-pointer data-[selected=true]:font-medium sm:min-h-9">
                    <PersonAvatar name={m.name} url={m.avatarUrl} className="size-6" />
                    <span className="min-w-0"><span className="block truncate">{m.name}</span><span className="block truncate text-xs font-normal text-muted-foreground">{m.email}</span></span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      <p className="sr-only" role="status" aria-live="polite">{open ? `${candidates.length} gợi ý thành viên` : ""}</p>

      {error && <FieldError>{error} Nội dung của bạn vẫn được giữ lại.</FieldError>}
    </div>
  )
}
