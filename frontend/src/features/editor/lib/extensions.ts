import { Extension, markInputRule, Node, type AnyExtension, type JSONContent, type MarkdownParseHelpers, type MarkdownRendererHelpers, type MarkdownToken, type RenderContext } from "@tiptap/core"
import Image from "@tiptap/extension-image"
import { TaskItem, TaskList } from "@tiptap/extension-list"
import { TableKit } from "@tiptap/extension-table"
import type { MarkType } from "@tiptap/pm/model"
import StarterKit from "@tiptap/starter-kit"
import { randomId } from "@/lib/format"
import { imageKey } from "./rendered"
import { isSafeUrl } from "./url"

type Tok = MarkdownToken & { loose?: boolean; checked?: boolean; items?: Tok[]; tokens?: Tok[] }
type H = MarkdownRendererHelpers

// ---- Cắt và dán trong trình sửa ----
// Khối khoá, phần tử khoá và ảnh chỉ mang một mã trong HTML; nội dung thật tra ở đây. Nhờ vậy trang web khác
// không chèn được HTML thô vào tài liệu bằng cách giả thuộc tính khi người dùng dán.
const session = randomId()
const byKey = new Map<string, Record<string, unknown>>()
const keyOf = new Map<string, string>()

function remember(attrs: Record<string, unknown>): string {
  const json = JSON.stringify(attrs)
  let key = keyOf.get(json)
  if (!key) {
    key = `${session}:${keyOf.size}`
    keyOf.set(json, key)
    byKey.set(key, attrs)
  }
  return key
}
const recall = (type: string) => [{
  tag: `[data-marko-${type}]`,
  priority: 100,
  getAttrs: (el: HTMLElement) => byKey.get(el.getAttribute(`data-marko-${type}`) ?? "") ?? false,
}]

// ---- Sinh Markdown ----

/** Escape cú pháp khối ở đầu mỗi dòng của đoạn văn; thư viện chỉ escape cú pháp trong câu. */
export function escapeLineStart(md: string): string {
  return md.split("\n").map((line) => line
    .replace(/^[ \t]+/, "") // thụt đầu đoạn không có nghĩa trong Markdown, để lại thì thành code
    .replace(/^(?=>)/, "\\")
    .replace(/^(#{1,6})(?=\s|$)/, "\\$1")
    .replace(/^([-+])(?=\s|$)/, "\\$1")
    .replace(/^(\d{1,9})([.)])(?=\s|$)/, "$1\\$2")
    .replace(/^(?=(-[ \t]*){3,}$)/, "\\")
    .replace(/^(?==+[ \t]*$)/, "\\")
    .replace(/^(?=-+[ \t]*$)/, "\\")
    .replace(/^\|/, "\\|")
    .replace(/^(?=:?-+:?[ \t]*(\||$))/, "\\")).join("\n")
}

/**
 * Thư viện viết `&`, `<`, `>` thành entity. Trả về dạng dễ đọc, và để ID tiêu đề không lẫn chữ "amp", "lt", "gt".
 * Bỏ qua khi code, link, ảnh hay HTML trong khối có sẵn `&`, vì ở đó entity là nội dung thật.
 */
function plainEntities(node: JSONContent, md: string): string {
  const own = (node.content ?? []).some((n) => (n.type !== "text" || n.marks?.some((m) => m.type === "code" || m.type === "link")) && JSON.stringify(n).includes("&"))
  if (own) return md
  return md.replace(/&gt;/g, ">").replace(/&lt;/g, "\\<").replace(/&amp;(#?\w+;)?/g, (_, entity?: string) => (entity ? `\\&${entity}` : "&"))
}

const linkTarget = (url: string, title: unknown) => {
  const u = /[\s()<>\\]/.test(url) || !url ? `<${url.replace(/[<>\\]/g, "\\$&").replace(/\n/g, " ")}>` : url
  return title ? `${u} "${String(title).replace(/["\\]/g, "\\$&")}"` : u
}

function longestRun(s: string, re: RegExp): number {
  return Math.max(0, ...(s.match(re) ?? []).map((x) => x.length))
}

const isList = (t: string | undefined) => t === "bulletList" || t === "orderedList" || t === "taskList"

/** Hai danh sách liền nhau phải khác ký hiệu, nếu không sẽ nhập làm một. */
export const markersOf = (type: string | undefined): string[] => (type === "orderedList" ? [".", ")"] : isList(type) ? ["-", "*", "+"] : [])

function renderList(node: JSONContent, h: H, ctx: RenderContext): string {
  const loose = !!node.attrs?.loose
  const family = markersOf(node.type)
  const clash = markersOf(ctx.previousNode?.type)[0] === family[0]
  const mark = (node.attrs?.marker as string | undefined) ?? family[clash ? 1 : 0]
  return (node.content ?? []).map((item, i) => {
    const bullet = node.type === "orderedList" ? `${Number(node.attrs?.start ?? 1) + i}${mark} ` : `${mark} `
    const kids = item.content ?? []
    let body = ""
    kids.forEach((kid, k) => {
      const prev = kids[k - 1]
      const needsBlank = kid.type === "table" || (kid.type === "paragraph" && ["paragraph", "blockquote", "table"].includes(prev?.type ?? "")) || (kid.type === "paragraph" && isList(prev?.type))
      if (k) body += loose || needsBlank ? "\n\n" : "\n"
      body += (h.renderChild?.(kid, k) ?? "").replace(/^\n+|\n+$/g, "")
    })
    const pad = " ".repeat(bullet.length)
    const box = node.type === "taskList" ? `[${item.attrs?.checked ? "x" : " "}] ` : ""
    return bullet + box + body.split("\n").map((l, n) => (n && l ? pad + l : l)).join("\n")
  }).join(loose ? "\n\n" : "\n")
}

/** Dùng bộ tách danh sách của marked thay cho bộ riêng của thư viện để không lệch với bản render. */
function parseList(token: Tok, h: MarkdownParseHelpers): JSONContent {
  const items = token.items ?? []
  const tasks = items.filter((i) => i.task).length
  // Danh sách trộn checkbox với mục thường thì trình sửa chưa biểu diễn được: báo lỗi để khối bị khoá.
  if (tasks && (tasks < items.length || token.ordered)) throw new Error("mixed list")
  const type = tasks ? "taskList" : token.ordered ? "orderedList" : "bulletList"
  const content = items.map((item): JSONContent => {
    const kids = (item.tokens ?? []).filter((t) => t.type !== "checkbox" && t.type !== "space").flatMap((t): JSONContent[] =>
      t.type === "text" ? [{ type: "paragraph", content: h.parseInline(t.tokens ?? [t]) }] : h.parseChildren([t]))
    if (kids[0]?.type !== "paragraph") kids.unshift({ type: "paragraph" })
    return tasks ? { type: "taskItem", attrs: { checked: !!item.checked }, content: kids } : { type: "listItem", content: kids }
  })
  return { type, attrs: { loose: !!token.loose, ...(token.ordered ? { start: Number(token.start ?? 1) } : {}) }, content }
}

const looseAttr = {
  loose: {
    default: false,
    parseHTML: (el: HTMLElement) => el.hasAttribute("data-loose"),
    renderHTML: (a: { loose?: boolean }) => (a.loose ? { "data-loose": "" } : {}),
  },
}
const list = {
  addAttributes(this: { parent?: () => object }) { return { ...this.parent?.(), ...looseAttr } },
  markdownTokenizer: null,
  renderMarkdown: renderList,
}

// ---- Vá các extension có sẵn ----

/** Gõ tắt kiểu `**đậm**`. Quy tắc gốc nhận cả dấu cách bên trong nên "1 * 2 * 3" thành chữ nghiêng. */
const typed = (...finds: RegExp[]) => ({
  addInputRules(this: { type: MarkType }) { return finds.map((find) => markInputRule({ find, type: this.type })) },
})

const patches: Record<string, object> = {
  bold: typed(/(?:^|\s)(\*\*(?!\s)([^*]+)(?<!\s)\*\*)$/, /(?:^|\s)(__(?!\s)([^_]+)(?<!\s)__)$/),
  italic: typed(/(?:^|\s)(\*(?!\s)([^*]+)(?<!\s)\*)$/, /(?:^|\s)(_(?!\s)([^_]+)(?<!\s)_)$/),
  paragraph: {
    parseMarkdown: (token: Tok, h: MarkdownParseHelpers) => ({ type: "paragraph", content: h.parseInline((token.tokens ?? []).filter((t) => t.type !== "checkbox")) }),
    renderMarkdown: (node: JSONContent, h: H) => escapeLineStart(plainEntities(node, h.renderChildren(node.content ?? []))),
  },
  hardBreak: {
    // Hai lần xuống dòng liền nhau mà viết bằng "  \n" thì thành dòng trống, tức là đoạn mới.
    renderMarkdown: (_: JSONContent, __: H, ctx: RenderContext) =>
      ctx.parentType === "heading" || !ctx.previousNode || ctx.previousNode.type === "hardBreak" ? "<br>" : "  \n",
  },
  heading: {
    renderMarkdown: (node: JSONContent, h: H) => {
      const text = plainEntities(node, h.renderChildren(node.content ?? [])).trim()
      // Dấu # ở cuối bị coi là phần đóng của tiêu đề.
      return text && `${"#".repeat(Number(node.attrs?.level ?? 1))} ${text.replace(/(^|\s)(#+)$/, "$1\\$2")}`
    },
  },
  codeBlock: {
    renderMarkdown: (node: JSONContent) => {
      const text = (node.content ?? []).map((n) => n.text ?? "").join("")
      const fence = "`".repeat(Math.max(3, longestRun(text, /`+/g) + 1))
      return `${fence}${node.attrs?.language ?? ""}\n${text}${text ? "\n" : ""}${fence}`
    },
  },
  code: { excludes: "" }, // `mã` trong chữ đậm vẫn đậm
  link: {
    renderMarkdown: (node: JSONContent, h: H) => {
      const url = String(node.attrs?.href ?? "")
      const text = h.renderChildren(node.content ?? [])
      return isSafeUrl(url) ? `[${text}](${linkTarget(url, node.attrs?.title)})` : text
    },
  },
  bulletList: { ...list, parseMarkdown: parseList },
  orderedList: { ...list, parseMarkdown: null },
  taskList: { ...list, parseMarkdown: null },
  tableCell: { content: "paragraph+" },
  tableHeader: { content: "paragraph+" },
  image: {
    // P0: chèn ảnh mới chưa có, nên không nhận ảnh từ bên ngoài. Ảnh đang có thì cắt dán được.
    addInputRules: () => [],
    // images: khoá ảnh → data:image đã nhúng trong bản render của server, để ảnh cục bộ hiện ra thay vì ô "Ảnh: tên".
    addOptions(this: { parent?: () => object }) { return { ...this.parent?.(), images: {} } },
    parseHTML: () => recall("image"),
    renderHTML(this: { options: { images?: Record<string, string> } }, { node }: { node: { attrs: Record<string, unknown> } }) {
      const src = String(node.attrs.src ?? "")
      const alt = String(node.attrs.alt ?? "")
      const key = { "data-marko-image": remember(node.attrs) }
      if (/^https:\/\//i.test(src)) return ["img", { ...key, src, alt, referrerpolicy: "no-referrer" }]
      const shown = isSafeUrl(src) ? this.options.images?.[imageKey(src)] : undefined
      if (shown) return ["img", { ...key, src: shown, alt }]
      const file = src.split(/[?#]/)[0].split(/[\\/]/).pop() ?? ""
      let name = file
      try { name = decodeURIComponent(file) } catch { /* giữ nguyên tên gốc */ }
      return ["span", { ...key, class: "doc-image" }, `Ảnh: ${isSafeUrl(src) && name ? name : alt || "không rõ tên"}`]
    },
    renderMarkdown: (node: JSONContent) => {
      const url = String(node.attrs?.src ?? "")
      const alt = String(node.attrs?.alt ?? "")
      return `![${alt.replace(/\\?([[\]])/g, "\\$1")}](${linkTarget(isSafeUrl(url) ? url : "", node.attrs?.title)})`
    },
  },
}

const patch = (e: AnyExtension): AnyExtension => (patches[e.name] ? e.extend(patches[e.name]) : e)
const patchKit = (kit: AnyExtension): AnyExtension =>
  kit.extend({ addExtensions(this: { parent?: () => AnyExtension[] }) { return (this.parent?.() ?? []).map(patch) } })

// ---- Phần tử khoá ----

const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i
const OPEN_TAG = /^<([a-z][\w-]*)(?:\s+[\w:.@-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*(\/?)>/i

/** Lấy trọn một phần tử HTML trong câu (`<kbd>Ctrl</kbd>`), thẻ lẻ, ghi chú hoặc dấu footnote `[^1]` ở đầu chuỗi. */
export function lockedInline(src: string): string | null {
  const simple = /^(\[\^[^\]\s]+\]|<!--[\s\S]*?-->|<\/[a-z][\w-]*\s*>)/i.exec(src)
  if (simple) return simple[0]
  const open = OPEN_TAG.exec(src)
  if (!open) return null
  if (open[2] || VOID.test(open[1])) return open[0]
  const tags = new RegExp(`<(/?)${open[1]}(?=[\\s>/])[^>]*>`, "gi")
  let depth = 0
  for (let m = tags.exec(src); m; m = tags.exec(src)) {
    depth += m[1] ? -1 : 1
    if (depth === 0) return src.slice(0, m.index + m[0].length)
  }
  return open[0]
}

const RawInline = Node.create({
  name: "rawInline",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({ text: { default: "", rendered: false } }),
  parseHTML: () => recall("inline"),
  renderHTML: ({ node }) => ["span", { "data-marko-inline": remember(node.attrs), class: "doc-raw-inline", contenteditable: "false" }, node.attrs.text],
  renderText: ({ node }) => node.attrs.text,
  markdownTokenizer: {
    name: "rawInline",
    level: "inline",
    start: (src: string) => src.search(/<[a-z!/]|\[\^/i),
    tokenize: (src: string) => {
      const raw = lockedInline(src)
      if (!raw) return undefined
      return { type: /^<br\s*\/?>$/i.test(raw) ? "br" : "rawInline", raw, text: raw }
    },
  },
  parseMarkdown: (token) => ({ type: "rawInline", attrs: { text: token.raw } }),
  renderMarkdown: (node) => String(node.attrs?.text ?? ""),
})

const RawBlock = Node.create({
  name: "rawBlock",
  group: "block",
  atom: true,
  addAttributes: () => ({ text: { default: "", rendered: false }, label: { default: "", rendered: false } }),
  parseHTML: () => recall("block"),
  renderHTML: ({ node }) => ["div", { "data-marko-block": remember({ text: node.attrs.text, label: node.attrs.label }), class: "doc-raw", contenteditable: "false" },
    ["p", {}, `${node.attrs.label} · giữ nguyên, sửa bằng mã nguồn`], ["pre", {}, node.attrs.text]],
  renderMarkdown: (node) => String(node.attrs?.text ?? ""),
})

/** `b`: số thứ tự khối trong file lúc mở. Khối mới không có. Không ghi ra HTML nên dán không làm trùng. */
const BlockId = Extension.create({
  name: "blockId",
  addGlobalAttributes: () => [{
    types: ["paragraph", "heading", "bulletList", "orderedList", "taskList", "blockquote", "codeBlock", "table", "horizontalRule", "rawBlock"],
    attributes: { b: { default: null, rendered: false, keepOnSplit: false } },
  }],
})

export const extensions: AnyExtension[] = [
  patchKit(StarterKit.configure({
    underline: false, // Markdown không có gạch chân
    link: { openOnClick: false, autolink: false, isAllowedUri: (url: string) => isSafeUrl(url), HTMLAttributes: { target: null } },
  })),
  patchKit(TableKit),
  patch(TaskList),
  TaskItem.configure({ nested: true, a11y: { checkboxLabel: (node) => `Đánh dấu xong: ${node.firstChild?.textContent || "mục trống"}` } }),
  patch(Image.configure({ inline: true })),
  RawInline,
  RawBlock,
  BlockId,
]

/** `extensions` kèm ảnh cục bộ của version đang sửa. Khối và Markdown không phụ thuộc vào ảnh nên `blocks.ts` vẫn dùng `extensions` gốc. */
export const withImages = (images: Record<string, string>): AnyExtension[] =>
  extensions.map((e) => (e.name === "image" ? e.configure({ images }) : e))
