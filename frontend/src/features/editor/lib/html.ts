import { isSafeUrl } from "./url"

/** Nội dung lưu trên server đã được chuẩn hoá thế này; bản nháp và mã nguồn có thể chưa, mà vị trí khối tính trên bản đã chuẩn hoá. */
export const normalizeSource = (s: string) => s.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n").normalize("NFC")

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
const INLINE: Record<string, string> = { b: "b", strong: "strong", i: "i", em: "em", code: "code", u: "u", s: "s", strike: "s", del: "s" }
const BLOCK = new Set(["div", "p", "li"])
const DROP = new Set(["script", "style", "template", "noscript"])

const parse = (html: string) => new DOMParser().parseFromString("<!doctype html><body>" + html, "text/html").body

/** Chỉ giữ chữ, đậm, nghiêng, code, link, xuống dòng. Thẻ khác bị bỏ vỏ, thuộc tính bị bỏ hết trừ href đã được phép. */
function serialise(body: HTMLElement, hrefs: Set<string>): string {
  let out = ""
  let need = false // vừa đóng một khối: nội dung nối tiếp phải xuống dòng
  const br = () => out !== "" && !out.endsWith("<br>")
  const lead = () => { if (need && br()) out += "<br>"; need = false }
  const walk = (n: Node) => {
    for (const c of Array.from(n.childNodes)) {
      if (c.nodeType === Node.TEXT_NODE) {
        const t = c.nodeValue ?? ""
        if (t === "") continue
        lead()
        out += esc(t).replace(/\u00a0/g, "&nbsp;")
        continue
      }
      if (c.nodeType !== Node.ELEMENT_NODE) continue // chú thích
      const el = c as Element
      const name = el.localName
      if (DROP.has(name)) continue
      if (name === "br") { out += "<br>"; need = false; continue }
      if (BLOCK.has(name)) {
        if (br()) out += "<br>"
        need = false
        walk(el)
        need = true
        continue
      }
      const tag = INLINE[name]
      const href = name === "a" ? el.getAttribute("href") : null
      if (!tag && name !== "a") { walk(el); continue }
      const before = out
      lead()
      const outer = out
      out = ""
      walk(el)
      const inner = out
      out = outer
      if (inner === "") { out = before; continue }
      if (tag) out += `<${tag}>${inner}</${tag}>`
      else if (href === null) out += `<a>${inner}</a>`
      else if (isSafeUrl(href) || hrefs.has(href)) out += `<a href="${esc(href).replace(/"/g, "&quot;")}">${inner}</a>`
      else out += inner
    }
  }
  walk(body)
  return out
}

/** HTML mới của khối sau khi lọc, hoặc null nếu không khác đoạn gốc (khi đó giữ nguyên từng ký tự của file). */
export function cleanRegion(html: string, source: string): string | null {
  const src = parse(source)
  const hrefs = new Set(Array.from(src.querySelectorAll("a[href]"), (a) => a.getAttribute("href") ?? ""))
  const a = serialise(src, hrefs)
  let b = serialise(parse(html), hrefs)
  if (!a.includes("&nbsp;")) b = b.replace(/&nbsp;/g, " ") // trình duyệt tự chèn khi gõ dấu cách
  if (!a.endsWith("<br>")) b = b.replace(/<br>$/, "")
  if (/^(<br>|\s)*$/.test(b)) b = ""
  // Khoảng trắng cuối khối (thường là dòng trống trước thẻ kế tiếp) trình duyệt hay làm mất; không tính là sửa.
  return a.trimEnd() === b.trimEnd() ? null : b
}

/** Thay từng khối đã sửa trong file gốc. Mọi vị trí tính trên bản gốc nên nối từ trái sang phải là đủ, phần ngoài khối không đổi ký tự nào. */
export function applyEdits(text: string, edits: Map<string, string>): string {
  const list: { start: number; end: number; html: string }[] = []
  for (const [id, html] of edits) {
    const m = /^(\d+):(\d+)$/.exec(id)
    if (m && +m[1] <= +m[2] && +m[2] <= text.length) list.push({ start: +m[1], end: +m[2], html })
  }
  list.sort((x, y) => x.start - y.start)
  let out = ""
  let last = 0
  for (const { start, end, html } of list) {
    if (start < last) continue
    const source = text.slice(start, end)
    let cleaned = cleanRegion(html, source)
    if (cleaned?.startsWith("\n") && text[start - 1] !== "\n" && !source.startsWith("\n")) cleaned = "\n" + cleaned // <pre> nuốt dòng đầu
    const tail = /\s*$/.exec(source)![0]
    if (cleaned && !/\s$/.test(cleaned)) cleaned += tail // giữ dòng trống trước thẻ kế tiếp
    out += text.slice(last, start) + (cleaned ?? source)
    last = end
  }
  return out + text.slice(last)
}
