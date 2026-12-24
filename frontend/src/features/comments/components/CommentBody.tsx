import { Fragment, type ReactNode } from "react"
import type { Person } from "@/lib/types"

const URL_RE = "https?:\\/\\/[^\\s<>\"']+"
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** Văn bản thuần, giữ xuống dòng, URL http/https thành link, @mention được làm đậm. Không dùng dangerouslySetInnerHTML. */
export function CommentBody({ body, mentions }: { body: string; mentions: Person[] }) {
  const names = mentions.map((m) => `@${m.name}`).sort((a, b) => b.length - a.length).map(escapeRe)
  const re = new RegExp(names.length ? `(${URL_RE})|(${names.join("|")})` : `(${URL_RE})`, "gu")
  const out: ReactNode[] = []
  let last = 0
  for (const m of body.matchAll(re)) {
    const i = m.index ?? 0
    if (i > last) out.push(body.slice(last, i))
    if (m[1]) {
      // Bỏ dấu câu cuối khỏi link.
      const trimmed = m[1].replace(/[.,;:!?)\]]+$/, "")
      out.push(<a key={i} href={trimmed} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline underline-offset-2 break-all">{trimmed}</a>)
      if (trimmed.length < m[1].length) out.push(m[1].slice(trimmed.length))
    } else {
      out.push(<strong key={i} className="font-semibold text-foreground">{m[0]}</strong>)
    }
    last = i + m[0].length
  }
  if (last < body.length) out.push(body.slice(last))
  return <p className="text-sm break-words whitespace-pre-wrap">{out.map((n, i) => <Fragment key={i}>{n}</Fragment>)}</p>
}
