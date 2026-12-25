import { getSchema, type JSONContent } from "@tiptap/core"
import { MarkdownManager } from "@tiptap/markdown"
import type { Node as PMNode } from "@tiptap/pm/model"
import { marked, type Token } from "marked"
import { extensions, markersOf } from "./extensions"
import { fixMarks } from "./marks"

// Tách file thành khối, mỗi khối nhớ nguyên văn. Ghép lại thì chỉ khối đã đổi mới sinh lại Markdown.

export type Block = { raw: string; gap: string; json: JSONContent }
export type OpenedDoc = { lead: string; blocks: Block[]; doc: JSONContent }

const manager = new MarkdownManager({ extensions })
const schema = getSchema(extensions)

const isYamlLine = (l: string) => l.trim() === "" || /^[\s#]/.test(l) || l === "-" || l.startsWith("- ")
const YAML_KEY = /^(?:[A-Za-z_][\w.-]*|"[^"]+"|'[^']+')\s*:(?:\s|$)/

/** Cùng luật với `splitFrontmatter` ở server: `---` giữa hai đường kẻ thường không phải frontmatter. */
function frontmatterOf(src: string): string {
  const m = /^---\n([\s\S]*?)\n(?:---|\.\.\.)(?:\n|$)/.exec(src)
  if (!m) return ""
  const lines = m[1].split("\n")
  const ok = lines[0].trim() !== "" && lines.every((l) => isYamlLine(l) || YAML_KEY.test(l)) && lines.some((l) => !isYamlLine(l))
  return ok ? m[0].replace(/\n$/, "") : ""
}

type AnyToken = Token & { tokens?: AnyToken[]; items?: AnyToken[]; header?: AnyToken[]; rows?: AnyToken[][] }
const hasBlockHtml = (t: AnyToken): boolean =>
  (t.type === "html" && "block" in t && !!t.block) ||
  [...(t.tokens ?? []), ...(t.items ?? []), ...(Array.isArray(t.header) ? t.header : []), ...(t.rows ?? []).flat()].some(hasBlockHtml)

const normHtml = (h: string) => h.replace(/\s+/g, " ").replace(/ ?<br ?\/?> ?/g, "<br>").trim()

/** Xuống dòng mềm hiện thành khoảng trắng ở trang đọc, nên trong trình sửa cũng là khoảng trắng. */
const flatten = (n: JSONContent): JSONContent =>
  n.type === "codeBlock" ? n
    : n.type === "text" ? { ...n, text: n.text?.replace(/[ \t]*\n[ \t]*/g, " ") }
      : n.content ? { ...n, content: n.content.map(flatten) } : n

/** Markdown của một khối đã sửa, không có dòng trống ở hai đầu. Khối trống trả "". */
export function toMarkdown(node: JSONContent): string {
  return manager.serialize({ type: "doc", content: [fixMarks(node)] }).replace(/^\n+|\s+$/g, "")
}

/** Trả nội dung trực quan của khối, hoặc null nếu trình sửa ghi lại sẽ làm đổi cách hiển thị. */
function parseBlock(raw: string, defs: string): JSONContent | null {
  try {
    const content = manager.parse(raw + defs).content ?? []
    if (content.length !== 1) return null
    const node = schema.nodeFromJSON(flatten(content[0]))
    node.check()
    const json = node.toJSON() as JSONContent
    const again = toMarkdown(json)
    return normHtml(marked.parse(raw + defs, { async: false })) === normHtml(marked.parse(again + defs, { async: false })) ? json : null
  } catch {
    return null
  }
}

const LABELS: Record<string, string> = { html: "HTML", def: "Định nghĩa link", list: "Danh sách", table: "Bảng", paragraph: "Đoạn văn", blockquote: "Trích dẫn", heading: "Tiêu đề", code: "Code" }
const FOOTNOTE_DEF = /^[ \t>]*\[\^[^\]]+\]:/m

export function openMarkdown(src: string): OpenedDoc {
  const blocks: Block[] = []
  const lock = (raw: string, gap: string, label: string) => blocks.push({ raw, gap, json: { type: "rawBlock", attrs: { text: raw, label } } })

  const front = frontmatterOf(src)
  if (front) lock(front, "", "Thông tin đầu file")
  const tokens = marked.lexer(src.slice(front.length))
  const links = Object.entries(tokens.links ?? {}).filter(([label]) => !label.startsWith("^"))
  // Chỉ kèm định nghĩa mà khối dùng tới, để file có hàng nghìn link không bị chậm.
  const defsFor = (raw: string) => {
    if (!links.length || !raw.includes("[")) return ""
    const text = raw.toLowerCase().replace(/\s+/g, " ")
    const used = links.filter(([label]) => text.includes(`[${label}`))
    return used.map(([label, l]) => `\n\n[${label}]: <${l.href ?? ""}>${l.title ? ` "${l.title.replace(/"/g, '\\"')}"` : ""}`).join("")
  }

  let lead = ""
  let inFootnote = false
  for (const t of tokens as AnyToken[]) {
    if (t.type === "space") {
      if (blocks.length) blocks[blocks.length - 1].gap += t.raw
      else lead += t.raw
      continue
    }
    const raw = t.raw.replace(/\n+$/, "")
    const gap = t.raw.slice(raw.length)
    const footnote = t.type !== "code" && FOOTNOTE_DEF.test(raw)
    // Đoạn thụt lề sau định nghĩa footnote là phần tiếp theo của footnote, không phải code.
    inFootnote = footnote || (inFootnote && /^( {4}|\t)/.test(raw))
    if (inFootnote) { lock(raw, gap, "Chú thích cuối trang"); continue }
    const json = t.type === "def" || hasBlockHtml(t) ? null : parseBlock(raw, defsFor(raw))
    if (json) blocks.push({ raw, gap, json })
    else lock(raw, gap, LABELS[t.type] ?? "Khối")
  }
  blocks.forEach((b, i) => { b.json = { ...b.json, attrs: { ...b.json.attrs, b: i } } })
  return { lead, blocks, doc: { type: "doc", content: blocks.length ? blocks.map((b) => b.json) : [{ type: "paragraph" }] } }
}

/** Bước tự kiểm tra lúc mở: ghép nguyên văn phải ra đúng file gốc. */
export const isLossless = (d: OpenedDoc, src: string) => d.lead + d.blocks.map((b) => b.raw + b.gap).join("") === src

const markerAt = (md: string, family: string[]) => (family.includes(".") ? /^\d+([.)])/ : /^([-*+])/).exec(md)?.[1]

/** Ghép tài liệu đang sửa thành Markdown. `original` là tài liệu lúc mở, do chính trình sửa đó tạo. */
export function saveMarkdown(opened: OpenedDoc, original: PMNode, current: PMNode): string {
  const { blocks, lead } = opened
  type Out = { md: string; i: number | null; type: string; kept: boolean }
  const out: Out[] = []
  const nodes: PMNode[] = []
  current.forEach((n) => { nodes.push(n) })
  const indexOf = (n: PMNode): number | null => (typeof n.attrs.b === "number" && blocks[n.attrs.b] ? n.attrs.b : null)
  const isKept = (n: PMNode) => { const i = indexOf(n); return i !== null && n.eq(original.child(i)) }

  nodes.forEach((n, k) => {
    const i = indexOf(n)
    const type = n.type.name
    if (isKept(n)) { out.push({ md: blocks[i!].raw, i, type, kept: true }); return }
    const json = n.toJSON() as JSONContent
    const family = markersOf(type)
    if (family.length) {
      const prev = out[out.length - 1]
      const next = nodes[k + 1]
      const taken = [
        prev && markersOf(prev.type)[0] === family[0] ? markerAt(prev.md, family) : undefined,
        next && isKept(next) && markersOf(next.type.name)[0] === family[0] ? markerAt(blocks[indexOf(next)!].raw, family) : undefined,
      ]
      const own = i === null ? undefined : markerAt(blocks[i].raw, family)
      json.attrs = { ...json.attrs, marker: [own, ...family].find((m) => m && !taken.includes(m)) ?? family[0] }
    }
    const md = toMarkdown(json)
    if (md) out.push({ md, i, type, kept: false }) // đoạn trống không có nghĩa trong Markdown
  })

  let s = lead
  out.forEach((o, k) => {
    s += o.md
    const next = out[k + 1]
    const gap = o.i === null ? "" : blocks[o.i].gap
    if (!next) { s += o.i === blocks.length - 1 && o.i !== null ? gap : "\n"; return }
    const adjacent = o.i !== null && next.i === o.i + 1
    // Tiêu đề viết sát đoạn văn mà đổi thành đoạn văn thì hai khối sẽ nhập làm một, nên cần dòng trống.
    const sameKind = [o, next].every((x) => x.kept || (x.i !== null && x.type === original.child(x.i).type.name))
    s += adjacent && (sameKind || /\n[ \t]*\n/.test(gap)) ? gap : "\n\n"
  })
  return s
}
