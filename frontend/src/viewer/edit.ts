// Chế độ sửa tại chỗ của viewer (server gắn data-marko-edit lên script của Marko, file không giả được).
// Chỉ ghi vào DOM qua execCommand để IME và undo của trình duyệt còn nguyên. Không bao giờ tự lưu: chỉ gửi nội dung khối đã sửa lên cha.
import { LIMITS, type EditCommand, type EditState, type ViewerMessage } from "./protocol"

const REGION = "[data-marko-e]"
const TYPING = new Set(["insertText", "insertCompositionText", "insertFromComposition", "insertReplacementText", "formatBold", "formatItalic", "formatUnderline"])
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const elOf = (n: Node | null) => (n instanceof Element ? n : n?.parentElement ?? null)

const CSS = `
${REGION}{cursor:text}
${REGION}:hover{outline:1px dashed #6b7280;outline-offset:2px}
${REGION}:focus{outline:2px solid #1d4ed8;outline-offset:2px}
${REGION},${REGION} *{user-select:text!important;-webkit-user-select:text!important}
`

const keepsBreaks = (el: Element) => /^(pre|pre-wrap|pre-line|break-spaces)$/.test(getComputedStyle(el).whiteSpace)

/** Chromium chèn <br> (kèm một <br> đệm ở cuối) khi Enter trong <pre>; file gốc cần "\n". Chỉ đổi bản gửi đi, không đụng DOM. */
const outgoing = (r: HTMLElement) => (keepsBreaks(r) ? r.innerHTML.replace(/<br>$/, "").replace(/<br>/g, "\n") : r.innerHTML)

export function startEditing(post: (m: ViewerMessage) => void, toast: (s: string) => void): (m: EditCommand) => void {
  let own = false // đang tự gọi execCommand: beforeinput của chính nó không bị chặn
  let region: HTMLElement | null = null
  let range: Range | null = null
  let lastState = ""
  const exec = (cmd: string, val?: string) => {
    own = true
    try { return document.execCommand(cmd, false, val) } finally { own = false }
  }

  document.documentElement.translate = false // trang dịch tự động không được lọt vào file
  const style = document.createElement("style")
  style.setAttribute("data-marko-ui", "")
  style.textContent = CSS
  ;(document.head ?? document.documentElement).appendChild(style)
  document.querySelectorAll("details").forEach((d) => { d.open = true })
  document.querySelectorAll("[contenteditable]").forEach((e) => e.removeAttribute("contenteditable"))
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(REGION))) {
    if (el.closest("button")) continue
    el.contentEditable = "true"
    el.spellcheck = false
  }
  exec("styleWithCSS", "false")

  const regionOf = (n: Node | null) => elOf(n)?.closest<HTMLElement>(REGION) ?? null
  const fixed = (el: HTMLElement) => { // chữ đã đậm hoặc nghiêng sẵn (tiêu đề, th): nút không có tác dụng
    const s = getComputedStyle(el)
    return { bold: Number(s.fontWeight) >= 600, italic: s.fontStyle === "italic" }
  }

  function postState() {
    const sel = getSelection()
    const r = sel && sel.rangeCount ? regionOf(sel.anchorNode) : null
    let state: EditState | null = null
    if (r && regionOf(sel!.focusNode) === r) {
      const f = fixed(r)
      const a = elOf(sel!.anchorNode)?.closest("a")
      state = {
        bold: f.bold ? null : document.queryCommandState("bold"),
        italic: f.italic ? null : document.queryCommandState("italic"),
        link: a && r.contains(a) ? (a.getAttribute("href") ?? "").slice(0, LIMITS.href) : null,
      }
    }
    const m = { type: "marko:edit-state" as const, state, undo: document.queryCommandEnabled("undo"), redo: document.queryCommandEnabled("redo") }
    const key = JSON.stringify(m)
    if (key === lastState) return
    lastState = key
    post(m)
  }

  document.addEventListener("selectionchange", () => {
    const sel = getSelection()
    const r = sel && sel.rangeCount ? regionOf(sel.anchorNode) : null
    if (r && regionOf(sel!.focusNode) === r) { region = r; range = sel!.getRangeAt(0).cloneRange() }
    postState()
  })

  // Link, nút và nhãn không được làm gì khi đang sửa (kể cả <a> trong SVG).
  const block = (e: MouseEvent) => { if (elOf(e.target as Node)?.closest("a, area, summary, label, button")) e.preventDefault() }
  addEventListener("click", block, true)
  addEventListener("click", (e) => { // bấm vào chữ của khối bị khoá thì nói rõ vì sao không gõ được
    const el = elOf(e.target as Node)
    if (el && !regionOf(el) && Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.nodeValue?.trim())) toast("Đoạn này chỉ sửa được bằng mã nguồn.")
  })
  addEventListener("auxclick", block, true)
  addEventListener("dragstart", (e) => e.preventDefault())
  addEventListener("drop", (e) => e.preventDefault())
  addEventListener("dragover", (e) => { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = "none" })

  document.addEventListener("beforeinput", (e) => {
    if (own || !e.cancelable) return // IME không huỷ được thì để trình duyệt tự làm, bước lọc ở cha lo phần còn lại
    if (e.inputType === "insertParagraph" || e.inputType === "insertLineBreak") { e.preventDefault(); exec("insertLineBreak") } // trong pre trình duyệt chèn "\n"
    else if (!TYPING.has(e.inputType) && !e.inputType.startsWith("delete") && !e.inputType.startsWith("history")) e.preventDefault()
  })

  document.addEventListener("paste", (e) => {
    const r = regionOf(e.target as Node)
    if (!r) return
    e.preventDefault()
    const t = (e.clipboardData?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n").replace(/\n$/, "")
    if (!t) { toast("Chỉ dán được chữ."); return }
    if (r.innerHTML.length + 6 * t.length > LIMITS.editHtml) { toast("Đoạn dán quá dài."); return }
    if (!t.includes("\n")) { exec("insertText", t); return }
    exec("insertHTML", t.split("\n").map(esc).join(keepsBreaks(r) ? "\n" : "<br>"))
  })

  document.addEventListener("input", (e) => {
    const r = regionOf(e.target as Node)
    if (r) post({ type: "marko:edit", id: r.getAttribute("data-marko-e") ?? "", html: outgoing(r) })
    postState()
  })

  document.addEventListener("keydown", (e) => {
    if (e.isComposing) return
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey
    const key = e.key.toLowerCase()
    const r = regionOf(e.target as Node)
    if (mod && (key === "b" || key === "i")) {
      e.preventDefault()
      if (r && !fixed(r)[key === "b" ? "bold" : "italic"]) exec(key === "b" ? "bold" : "italic")
    } else if (mod && key === "k") {
      e.preventDefault()
      if (r) post({ type: "marko:edit-shortcut", key: "link" })
    } else if (mod && key === "s") {
      e.preventDefault()
      post({ type: "marko:edit-shortcut", key: "save" })
    } else if (r && !mod && e.target instanceof Element && e.target.closest("summary")) {
      if (e.key === " ") { e.preventDefault(); exec("insertText", " ") } else if (e.key === "Enter") { e.preventDefault(); exec("insertLineBreak") }
    }
  })
  addEventListener("keyup", (e) => { if (e.key === " " && elOf(e.target as Node)?.closest("summary")) e.preventDefault() })

  return (m) => {
    const r = region
    if (!r || !r.isConnected) return
    const sel = getSelection()
    if (!sel) return
    if (regionOf(sel.anchorNode) !== r && range) { r.focus(); sel.removeAllRanges(); sel.addRange(range) }
    const f = fixed(r)
    switch (m.command) {
      case "bold": if (!f.bold) exec("bold"); break
      case "italic": if (!f.italic) exec("italic"); break
      case "undo": exec("undo"); break
      case "redo": exec("redo"); break
      case "link": {
        const a = elOf(sel.anchorNode)?.closest("a")
        if (a && r.contains(a)) sel.selectAllChildren(a)
        if (m.href === "") exec("unlink")
        else if (sel.isCollapsed) exec("insertHTML", `<a href="${esc(m.href)}">${esc(m.href)}</a>`)
        else exec("createLink", m.href)
      }
    }
    postState()
  }
}
