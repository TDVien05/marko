import type { JSONContent } from "@tiptap/core"

// `**(chữ),**sau` không phải chữ đậm: theo CommonMark, dấu * cạnh dấu câu chỉ có tác dụng khi phía ngoài là
// khoảng trắng hoặc dấu câu. Gặp trường hợp đó thì đẩy ký tự ở mép ra ngoài phần đậm, nghiêng, gạch ngang.

type Marks = NonNullable<JSONContent["marks"]>
type Char = { c: string; marks: Marks }
type Item = Char | { node: JSONContent }

const DELIMITED = ["bold", "italic", "strike"]
const isChar = (x: Item | undefined): x is Char => !!x && "c" in x
const get = (x: Item | undefined, type: string) => (isChar(x) ? x.marks.find((m) => m.type === type) : undefined)
const href = (x: Item | undefined) => get(x, "link")?.attrs?.href as string | undefined
const isSpace = (c: string) => /\s/u.test(c)
const isPunct = (c: string) => /[\p{P}\p{S}]/u.test(c)

/** Ký tự nằm ngay trong hoặc ngay ngoài dấu ** có phải là dấu câu hay không, tính cả ` và [ ] ( ) sẽ được sinh ra. */
function badEdge(items: Item[], from: number, to: number, side: "start" | "end"): boolean {
  const step = side === "start" ? -1 : 1
  const at = side === "start" ? from : to
  const inner = items[at]
  const outer = items[at + step]
  if (!isChar(inner)) return false
  if (isSpace(inner.c)) return true
  const other = side === "start" ? to : from
  const innerLink = href(inner)
  // Link nằm trọn trong phần đậm và ngắn hơn nó thì dấu ** nằm ngoài dấu [ ].
  const linkInside = innerLink !== undefined && innerLink !== href(outer) && href(items[other]) !== innerLink
  if (!isPunct(inner.c) && !get(inner, "code") && !linkInside) return false
  if (!isChar(outer)) return false
  // Phía ngoài là dấu ` của code, dấu ) của link vừa đóng, hoặc dấu [ của link bọc cả phần đậm.
  if (isSpace(outer.c) || get(outer, "code") || (innerLink !== href(outer) && !(linkInside && !href(outer)))) return false
  // Chỉ dấu câu P được mọi phiên bản CommonMark công nhận; ký hiệu như emoji ở phía ngoài thì coi như chữ.
  return !/[\p{P}$+<=>^`|~]/u.test(outer.c)
}

function fixInline(content: JSONContent[]): JSONContent[] {
  const items: Item[] = content.flatMap((n): Item[] =>
    n.type === "text" ? [...(n.text ?? "")].map((c) => ({ c, marks: n.marks ?? [] })) : [{ node: n }])
  for (const type of DELIMITED) {
    for (let i = 0; i < items.length; i++) {
      if (!get(items[i], type)) continue
      let from = i
      let to = i
      while (get(items[to + 1], type)) to++
      i = to
      const drop = (k: number) => {
        const x = items[k] as Char
        items[k] = { ...x, marks: x.marks.filter((m) => m.type !== type) }
      }
      while (from <= to && badEdge(items, from, to, "start")) drop(from++)
      while (from <= to && badEdge(items, from, to, "end")) drop(to--)
    }
  }
  const out: JSONContent[] = []
  let key = ""
  for (const x of items) {
    if (!isChar(x)) { out.push(x.node); key = ""; continue }
    const k = JSON.stringify(x.marks)
    if (k === key) out[out.length - 1].text += x.c
    else out.push({ type: "text", text: x.c, ...(x.marks.length ? { marks: x.marks } : {}) })
    key = k
  }
  return out
}

export function fixMarks(node: JSONContent): JSONContent {
  if (!node.content) return node
  if (!node.content.some((n) => n.type === "text")) return { ...node, content: node.content.map(fixMarks) }
  const marked = node.content.some((n) => n.marks?.some((m) => DELIMITED.includes(m.type)))
  return marked ? { ...node, content: fixInline(node.content) } : node
}
