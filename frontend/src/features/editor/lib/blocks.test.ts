import { getSchema, type JSONContent } from "@tiptap/core"
import { marked } from "marked"
import { describe, expect, it } from "vitest"
import { isLossless, openMarkdown, saveMarkdown, toMarkdown } from "./blocks"
import { extensions } from "./extensions"

const schema = getSchema(extensions)
const html = (md: string) => marked.parse(md, { async: false })
const dom = (md: string) => new DOMParser().parseFromString(html(md), "text/html").body
const text = (s: string, ...marks: string[]): JSONContent => ({ type: "text", text: s, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) })
const p = (...content: JSONContent[]): JSONContent => ({ type: "paragraph", content })
const bullets = (...items: string[]): JSONContent => ({ type: "bulletList", content: items.map((s) => ({ type: "listItem", content: [p(text(s))] })) })

/** Mở file, sửa danh sách khối rồi ghép lại như trình sửa. */
function edit(src: string, change: (blocks: JSONContent[]) => JSONContent[]): string {
  const opened = openMarkdown(src)
  expect(isLossless(opened, src)).toBe(true)
  const original = schema.nodeFromJSON(opened.doc)
  const next = change(structuredClone(opened.doc.content ?? []))
  return saveMarkdown(opened, original, schema.nodeFromJSON({ type: "doc", content: next }))
}
const append = (s: string, i: number) => (blocks: JSONContent[]) => {
  let n = blocks[i]
  while (n.content?.[0] && n.content[0].type !== "text") n = n.content[0]
  n.content![0].text += s
  return blocks
}

const FILE = `---
title: Kế hoạch
tags: [a,  b]
---

# Kế hoạch   phát hành

Đoạn *mở đầu* có chú thích[^1] và phím <kbd>Ctrl</kbd>,
viết trên hai dòng.
* sao
* gạch

  đoạn trong mục

|Tên|Số|
|:-|-:|
|An|\`a\\|b\`|


<details>
<summary>Mở</summary>
nội dung
</details>

1) một
1) hai

~~~js
const a = 1
~~~

Xem [tài liệu][ref].

[ref]: https://vi.example.vn  "Tham chiếu"
[^1]: Chú thích
    viết tiếp

    đoạn hai của chú thích`

describe("lưu hai lần liền nhau từ cùng một bản mở", () => {
  it("lưu, sửa tiếp rồi lưu lần nữa vẫn giữ nguyên phần chưa đụng tới", () => {
    const opened = openMarkdown(FILE)
    const original = schema.nodeFromJSON(opened.doc)
    const first = structuredClone(opened.doc.content ?? [])
    append(" một", 1)(first)
    const second = structuredClone(first)
    append(" hai", 1)(second)
    const save = (blocks: JSONContent[]) => saveMarkdown(opened, original, schema.nodeFromJSON({ type: "doc", content: blocks }))
    const a = save(first)
    const b = save(second)
    expect(a).toContain(" một")
    expect(b).toContain(" một hai")
    expect(b.replace(" một hai", "")).toBe(a.replace(" một", ""))
  })
})

describe("mở và ghép lại", () => {
  it("không sửa thì giữ nguyên từng ký tự", () => {
    expect(edit(FILE, (b) => b)).toBe(FILE)
    for (const s of ["", "\n\n", "a", "\n\na\n\n\n\nb\n", "---\n\nkẻ\n\n---\n", "# a\nb\n- c\n# d"]) expect(edit(s, (b) => b)).toBe(s)
  })

  it("chỉ khối đã sửa mới khác", () => {
    const types = openMarkdown(FILE).blocks.map((b) => b.json.type)
    const sentence = types.indexOf("paragraph")
    expect(edit(FILE, append("!", types.indexOf("heading")))).toBe(FILE.replace("# Kế hoạch   phát hành", "# Kế hoạch   phát hành!"))
    expect(edit(FILE, append("rất ", sentence))).toBe(
      FILE.replace("Đoạn *mở đầu* có chú thích[^1] và phím <kbd>Ctrl</kbd>,\nviết", "Đoạn rất *mở đầu* có chú thích[^1] và phím <kbd>Ctrl</kbd>, viết"))
    expect(edit(FILE, append("!", types.indexOf("bulletList")))).toBe(FILE.replace("* sao\n* gạch", "* sao!\n\n* gạch"))
    expect(edit(FILE, append("!", types.indexOf("codeBlock")))).toBe(FILE.replace("~~~js\nconst a = 1\n~~~", "```js\nconst a = 1!\n```"))
  })

  it("khoá frontmatter, HTML, định nghĩa link và cả phần thụt lề của footnote", () => {
    const locked = openMarkdown(FILE).blocks.filter((b) => b.json.type === "rawBlock").map((b) => b.raw)
    expect(locked[0]).toMatch(/^---\ntitle/)
    expect(locked.some((r) => r.startsWith("<details>"))).toBe(true)
    expect(locked.some((r) => r.startsWith("[ref]:"))).toBe(true)
    expect(locked.join("\n")).toContain("đoạn hai của chú thích")
  })

  it("đường kẻ đầu file không bị nhầm là frontmatter", () => {
    expect(openMarkdown("---\n\nchữ\n\n---\n").blocks.map((b) => b.json.type)).toEqual(["horizontalRule", "paragraph", "horizontalRule"])
  })

  it("xoá khối khoá thì phần còn lại vẫn nguyên", () => {
    expect(edit("a\n\n<div>x</div>\n\nb\n", (b) => [b[0], b[2]])).toBe("a\n\nb\n")
  })

  it("tiêu đề viết sát đoạn văn đổi thành đoạn văn thì không nhập làm một", () => {
    expect(edit("# a\nb\n", (b) => [{ ...b[0], type: "paragraph" }, b[1]])).toBe("a\n\nb\n")
    expect(edit("# a\nb\n", append("!", 0))).toBe("# a!\nb\n")
  })

  it("đoạn trống bị bỏ, khối mới có dòng trống ở hai phía", () => {
    expect(edit("a\n\nb\n", (b) => [b[0], p(), p(text("mới")), p(), b[1], p()])).toBe("a\n\nmới\n\nb\n")
  })

  it("danh sách mới cạnh danh sách cũ không nhập làm một", () => {
    for (const out of [edit("- a\n", (b) => [b[0], bullets("b")]), edit("- a\n", (b) => [bullets("b"), b[0]])]) {
      expect(out).toContain("- a")
      expect(dom(out).querySelectorAll("ul")).toHaveLength(2)
    }
  })
})

describe("sinh Markdown", () => {
  const SAMPLES = ["<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "*sao*", "_gạch_", "**đậm**", "`mã`", "[a](javascript:alert(1))", "![x](https://evil.vn/a.png)",
    "# đầu", "- mục", "+ cộng", "1. số", "2) hai", "> trích", "a | b | c", "| a |", "~~x~~", "&lt;b&gt;", "&copy;", "a & b < c > d", "\\", "[^1]", "[^1]: x", "---", "***", "===", "```", "~~~",
    "<https://x.vn>", "dấu * lẻ và _ lẻ", "[ref]: http://x", "    thụt", ":-", ":-:|-", "C #", "#", "![", "x!"]
  const CONTEXTS: Record<string, (s: string) => JSONContent> = {
    "đầu đoạn": (s) => p(text(s)),
    "giữa đoạn": (s) => p(text(`trước ${s} sau`)),
    "sau xuống dòng": (s) => p(text("trước"), { type: "hardBreak" }, text(s)),
    "mục": (s) => bullets(s),
    "tiêu đề": (s) => ({ type: "heading", attrs: { level: 2 }, content: [text(s)] }),
    "ô bảng": (s) => ({ type: "table", content: [{ type: "tableRow", content: [{ type: "tableHeader", content: [p(text("h"))] }] }, { type: "tableRow", content: [{ type: "tableCell", content: [p(text(s))] }] }] }),
  }
  it.each(Object.entries(CONTEXTS))("ký tự đặc biệt ở %s hiện đúng như đã gõ", (name, make) => {
    for (const s of SAMPLES) {
      const md = toMarkdown(make(s))
      const body = dom(md)
      const flat = (x: string | null | undefined) => (x ?? "").replace(/\s+/g, " ").trim()
      const want = { "giữa đoạn": `trước ${s} sau`, "sau xuống dòng": `trước${s.trim()}`, "ô bảng": `h ${s}` }[name] ?? s
      expect(flat(body.textContent), md).toBe(flat(want))
      const tags = [...body.querySelectorAll("*")].map((e) => e.localName).filter((t) => !["p", "br", "ul", "li", "h2", "table", "thead", "tbody", "tr", "th", "td"].includes(t))
      expect(tags.filter((t) => !(t === "a" && s.includes("://"))), md).toEqual([])
      expect(body.querySelectorAll("ul ul, table table, h2 h2").length).toBe(0)
      if (name !== "ô bảng") expect(body.querySelector("table"), md).toBeNull()
    }
  })

  it("rào code dài hơn dấu ` bên trong", () => {
    const md = toMarkdown({ type: "codeBlock", attrs: { language: "md" }, content: [text("```\nx\n```")] })
    expect(dom(md).querySelector("pre")?.textContent).toBe("```\nx\n```\n")
  })

  it("xuống dòng: hai lần liền nhau vẫn trong một đoạn, trong bảng và tiêu đề thành <br>", () => {
    const br = { type: "hardBreak" }
    expect(dom(toMarkdown(p(text("a"), br, br, text("b")))).innerHTML.trim()).toBe("<p>a<br><br>b</p>")
    expect(toMarkdown({ type: "heading", attrs: { level: 1 }, content: [text("a"), br, text("b")] })).toBe("# a<br>b")
    const cell = { type: "tableHeader", content: [p(text("a")), p(text("b"))] }
    expect(toMarkdown({ type: "table", content: [{ type: "tableRow", content: [cell] }] })).toContain("a<br>b")
  })

  it("link và ảnh có javascript: không được ghi ra file", () => {
    const link = p({ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "java\tscript:alert(1)" } }] })
    expect(toMarkdown(link)).toBe("x")
    expect(toMarkdown(p({ type: "image", attrs: { src: "javascript:alert(1)", alt: "a" } }))).not.toContain("javascript")
  })

  it("link có dấu cách hoặc ngoặc vẫn là link", () => {
    for (const href of ["a b.md", "https://x.vn/a_(b)", "#mục-1"]) {
      const md = toMarkdown(p({ type: "text", text: "x", marks: [{ type: "link", attrs: { href } }] }))
      expect(decodeURI(dom(md).querySelector("a")?.getAttribute("href") ?? ""), md).toBe(href)
    }
  })
})

describe("đậm, nghiêng, gạch ngang ở mép", () => {
  const bold = (...c: JSONContent[]) => toMarkdown(p(...c))
  it("đẩy dấu câu và khoảng trắng ra ngoài khi Markdown không nhận", () => {
    expect(bold(text("(chữ),", "bold"), text("sau"))).toBe("**(chữ)**,sau")
    expect(bold(text("trước"), text(" chữ ", "bold"), text("sau"))).toBe("trước **chữ** sau")
    expect(bold(text("trước"), text("“chữ”", "italic"), text("sau"))).toBe("trước“*chữ*”sau")
    expect(bold(text("a"), text(".", "bold"), text("b"))).toBe("a.b")
  })
  it("giữ nguyên vùng chọn khi Markdown nhận được", () => {
    expect(bold(text("Lưu ý:", "bold"), text(" đọc kỹ"))).toBe("**Lưu ý:** đọc kỹ")
    expect(bold(text("Xong.", "bold"))).toBe("**Xong.**")
  })
  it("mọi vùng chọn đều ra đúng chữ và đúng phần đậm", () => {
    const s = "Xem (mục 2.1), “ghi chú” – 50% và a_b; hết!"
    for (const [mark, tag] of [["bold", "strong"], ["italic", "em"], ["strike", "del"]]) {
      for (let i = 0; i < s.length; i++) for (let j = i + 1; j <= s.length; j++) {
        const parts = [text(s.slice(0, i)), text(s.slice(i, j), mark), text(s.slice(j))].filter((x) => x.text)
        const md = bold(...parts)
        const body = dom(md)
        const core = s.slice(i, j).replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, "")
        expect(body.textContent?.trim(), md).toBe(s)
        expect(body.querySelectorAll(tag).length, md).toBeLessThanOrEqual(1)
        if (core) expect(body.querySelector(tag)?.textContent, md).toContain(core)
      }
    }
  })
  it("chữ đậm cạnh code và link", () => {
    const link = { type: "link", attrs: { href: "https://x.vn" } }
    const cases: JSONContent[][] = [
      [text("a"), text("mã", "code", "bold"), text("b")],
      [text("a "), text("mã", "code", "bold"), text(" b")],
      [text("a"), { type: "text", text: "l", marks: [link, { type: "bold" }] }, text(" đậm", "bold"), text("b")],
      [{ type: "text", text: "l", marks: [link] }, text("đậm", "bold")],
    ]
    for (const c of cases) {
      const body = dom(bold(...c))
      expect(body.textContent?.trim()).toBe(c.map((x) => x.text).join(""))
    }
    expect(bold(...cases[2])).toBe("a[l](https://x.vn) **đậm**b")
    expect(bold(...cases[1])).toBe("a **`mã`** b")
  })
})
