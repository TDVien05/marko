// Chạy trong iframe sandbox (origin rỗng), ở đầu <head>, trước script của tài liệu.
// Build thành một file IIFE bằng `npm run build:viewer`. Mọi thứ viewer thêm vào DOM đều có data-marko-ui.
import {
  collectText, createAnchor, offsetsToRange, rangeToOffsets, resolveAnchor, trimOffsets, type TextIndex,
} from "./anchor"
import { startEditing } from "./edit"
import {
  DRAFT_ID, LIMITS, type Anchor, type EditCommand, type HeadingInfo, type ParentMessage, type Rect, type ResolvedResult, type ViewerMessage,
} from "./protocol"

/* ---------- 1. Chạy ngay: storage shim và bắt lỗi ảnh ---------- */

function makeStorage(): Storage {
  const data = new Map<string, string>()
  const api = {
    get length() { return data.size },
    key: (i: number) => Array.from(data.keys())[i] ?? null,
    getItem: (k: string) => (data.has(String(k)) ? (data.get(String(k)) as string) : null),
    setItem: (k: string, v: string) => { data.set(String(k), String(v)) },
    removeItem: (k: string) => { data.delete(String(k)) },
    clear: () => data.clear(),
  }
  return new Proxy(api, {
    get: (t, p) => (p in t ? (t as never)[p as never] : typeof p === "string" && data.has(p) ? data.get(p) : undefined),
    set: (_t, p, v) => { if (typeof p === "string") data.set(p, String(v)); return true },
    deleteProperty: (_t, p) => { if (typeof p === "string") data.delete(p); return true },
    has: (t, p) => p in t || (typeof p === "string" && data.has(p)),
    ownKeys: () => Array.from(data.keys()),
    getOwnPropertyDescriptor: (_t, p) =>
      typeof p === "string" && data.has(p)
        ? { value: data.get(p), writable: true, enumerable: true, configurable: true }
        : undefined,
  }) as unknown as Storage
}

// Đọc window.localStorage trong origin rỗng sẽ ném lỗi, nên thay bằng bản trong bộ nhớ trước khi script nào chạy.
for (const name of ["localStorage", "sessionStorage"] as const) {
  try {
    const store = makeStorage()
    Object.defineProperty(window, name, { configurable: true, get: () => store })
  } catch { /* trình duyệt không cho thay thì thôi */ }
}

const scriptEl = document.currentScript ?? document.querySelector("script[data-app-origin]")
const appOrigin = scriptEl?.getAttribute("data-app-origin") ?? ""

const editing = scriptEl?.hasAttribute("data-marko-edit") ?? false
let runEdit: ReturnType<typeof startEditing> | undefined

const failedImages = new Set<HTMLImageElement>()
window.addEventListener(
  "error",
  (e) => {
    if (e.target instanceof HTMLImageElement) {
      failedImages.add(e.target)
      if (initialized) replaceImage(e.target)
    }
  },
  true,
)

/* ---------- 2. Trạng thái ---------- */

type Resolved = { start: number; end: number; range: Range }

let initialized = false
let index: TextIndex | null = null
let indexDirty = true
let anchors = new Map<string, Anchor>()
let activeId: string | null = null
let resolved = new Map<string, Resolved>()
let lastResultsKey = ""
let lastHeadingsKey = ""
let lastSelKey = "null"
let lastActiveHeading: string | null | undefined
let headingEls: HTMLElement[] = []

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false
const getRoot = (): Element | null => document.querySelector("[data-marko-root]") ?? document.body

function getIndex(): TextIndex {
  if (!index || indexDirty) {
    const root = getRoot()
    index = root ? collectText(root) : { text: "", nodes: [] }
    indexDirty = false
  }
  return index
}

function post(msg: ViewerMessage) {
  if (window.parent === window || !appOrigin) return
  try { window.parent.postMessage(msg, appOrigin) } catch { /* bỏ qua */ }
}

/* ---------- 3. CSS và UI nhỏ ---------- */

const CSS_TEXT = `
::highlight(marko-thread){background-color:rgba(250,204,21,.38);color:inherit;text-decoration:underline;text-decoration-color:#a16207;text-decoration-thickness:1px}
::highlight(marko-active){background-color:rgba(250,204,21,.75);color:inherit;text-decoration:underline;text-decoration-color:#854d0e;text-decoration-thickness:2px}
::highlight(marko-draft){background-color:rgba(96,165,250,.4);color:inherit;text-decoration:underline dashed;text-decoration-color:#1d4ed8;text-decoration-thickness:2px}
[data-marko-wrap]{display:block;max-width:100%;overflow-x:auto}
.marko-copy{position:absolute!important;top:6px!important;right:6px!important;width:36px!important;height:36px!important;margin:0!important;padding:0!important;display:flex!important;align-items:center!important;justify-content:center!important;border:1px solid #9ca3af!important;border-radius:6px!important;background:#fff!important;color:#1f2937!important;cursor:pointer!important;opacity:.9;user-select:none!important;-webkit-user-select:none!important;font:inherit!important;box-shadow:none!important}
.marko-copy:hover,.marko-copy:focus-visible{opacity:1}
.marko-copy:focus-visible{outline:2px solid #1d4ed8!important;outline-offset:2px!important}
.marko-copy svg{width:18px;height:18px;pointer-events:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.marko-img-fallback{display:inline-flex!important;align-items:center;gap:.5em;max-width:100%;box-sizing:border-box;padding:.5em .75em;border:1px dashed #6b7280;border-radius:6px;background:#f3f4f6!important;color:#374151!important;font:14px/1.4 system-ui,sans-serif!important;font-style:normal!important;vertical-align:middle}
.marko-img-fallback svg{flex:none;width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.marko-toast{position:fixed!important;left:50%!important;bottom:16px!important;transform:translateX(-50%)!important;z-index:2147483647!important;max-width:calc(100vw - 32px);padding:8px 14px!important;border-radius:8px!important;background:#111827!important;color:#fff!important;font:14px/1.4 system-ui,sans-serif!important;pointer-events:none;opacity:0;transition:opacity .15s}
.marko-toast[data-show]{opacity:1}
`

const ICON_COPY = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>'
const ICON_CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20 6 9 17l-5-5"/></svg>'
const ICON_IMAGE = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/></svg>'

function installCss() {
  const style = document.createElement("style")
  style.setAttribute("data-marko-ui", "")
  style.textContent = CSS_TEXT
  ;(document.head ?? document.documentElement).appendChild(style)
}
installCss()

let toastEl: HTMLElement | null = null
let toastTimer = 0
function toast(message: string) {
  if (!document.body) return
  if (!toastEl || !toastEl.isConnected) {
    toastEl = document.createElement("div")
    toastEl.className = "marko-toast"
    toastEl.setAttribute("data-marko-ui", "")
    toastEl.setAttribute("role", "status")
    toastEl.setAttribute("aria-live", "polite")
    document.body.appendChild(toastEl)
  }
  const el = toastEl
  el.removeAttribute("data-show")
  // Đổi nội dung sau một nhịp để trình đọc màn hình đọc lại cả khi thông báo giống lần trước.
  window.setTimeout(() => { el.textContent = message; el.setAttribute("data-show", "") }, 30)
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => el.removeAttribute("data-show"), 3000)
}

/* ---------- 4. Highlight ---------- */

const highlightsSupported = typeof Highlight !== "undefined" && typeof CSS !== "undefined" && "highlights" in CSS

function paintHighlights() {
  if (!highlightsSupported) return
  const groups: Record<string, Range[]> = { "marko-thread": [], "marko-active": [], "marko-draft": [] }
  for (const [id, r] of resolved) {
    if (id === DRAFT_ID) groups["marko-draft"].push(r.range)
    else if (id === activeId) groups["marko-active"].push(r.range)
    else groups["marko-thread"].push(r.range)
  }
  const priority: Record<string, number> = { "marko-thread": 0, "marko-active": 1, "marko-draft": 2 }
  for (const name of Object.keys(groups)) {
    if (groups[name].length === 0) { CSS.highlights.delete(name); continue }
    const h = new Highlight(...groups[name])
    h.priority = priority[name]
    CSS.highlights.set(name, h)
  }
}

/* ---------- 5. Anchor ---------- */

// shortcut: tìm gần đúng chạy trên luồng chính, file HTML 2 MB đổi chữ liên tục và có hàng trăm thread mất vị trí thì mỗi lần đổi tốn dưới 1 s; khi gặp thật thì chuyển sang Worker.
let cacheText = ""
const posCache = new Map<string, { start: number; end: number } | null>()

function resolveAll(force: boolean) {
  const idx = getIndex()
  if (idx.text !== cacheText) {
    cacheText = idx.text
    posCache.clear()
  }
  const next = new Map<string, Resolved>()
  const results: ResolvedResult[] = []
  for (const [id, anchor] of anchors) {
    const key = JSON.stringify(anchor)
    if (!posCache.has(key)) posCache.set(key, resolveAnchor(idx.text, anchor))
    const pos = posCache.get(key)!
    const range = pos ? offsetsToRange(idx, pos.start, pos.end) : null
    if (pos && range) {
      next.set(id, { ...pos, range })
      results.push({ id, start: pos.start })
    } else {
      results.push({ id, start: null })
    }
  }
  resolved = next
  paintHighlights()
  const resultsKey = JSON.stringify(results)
  if (force || resultsKey !== lastResultsKey) {
    lastResultsKey = resultsKey
    post({ type: "marko:anchors-resolved", results })
  }
}

/** Rect của từng đoạn text trong vùng, không tính rect của phần tử bao quanh. */
function textRects(pos: { start: number; end: number }): DOMRect[] {
  const idx = getIndex()
  const out: DOMRect[] = []
  const tmp = document.createRange()
  for (const { node, start } of idx.nodes) {
    const end = start + node.data.length
    if (end <= pos.start) continue
    if (start >= pos.end) break
    tmp.setStart(node, Math.max(pos.start, start) - start)
    tmp.setEnd(node, Math.min(pos.end, end) - start)
    for (const r of Array.from(tmp.getClientRects())) if (r.width > 0 || r.height > 0) out.push(r)
  }
  return out
}

/* ---------- 6. Vùng chọn ---------- */

function lastRect(range: Range): Rect | null {
  const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0)
  const r = rects.length ? rects[rects.length - 1] : range.getBoundingClientRect()
  if (r.width === 0 && r.height === 0) return null
  return { top: r.top, left: r.left, width: r.width, height: r.height }
}

function emitSelection() {
  let payload: { anchor: Anchor; rect: Rect } | null = null
  const sel = window.getSelection()
  if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
    const range = sel.getRangeAt(0)
    const idx = getIndex()
    const off = rangeToOffsets(idx, range)
    if (off) {
      const t = trimOffsets(idx.text, off.start, off.end)
      const anchor = createAnchor(idx.text, t.start, t.end)
      const rect = anchor ? lastRect(range) : null
      if (anchor && rect) payload = { anchor, rect }
    }
  }
  const key = JSON.stringify(payload)
  if (key === lastSelKey) return
  lastSelKey = key
  post({ type: "marko:selection", selection: payload })
}

let selTimer = 0
function scheduleSelection() {
  window.clearTimeout(selTimer)
  selTimer = window.setTimeout(emitSelection, 100)
}

let rafPending = false
function onScrollOrResize() {
  if (rafPending) return
  rafPending = true
  requestAnimationFrame(() => {
    rafPending = false
    if (lastSelKey !== "null") emitSelection()
    emitActiveHeading()
  })
}

/* ---------- 7. Heading ---------- */

function refreshHeadings() {
  const root = getRoot()
  headingEls = root ? (Array.from(root.querySelectorAll("h1, h2, h3")) as HTMLElement[]).filter((h) => !h.closest("[data-marko-ui]")) : []
  let n = 0
  for (const h of headingEls) {
    if (h.id) continue
    let id: string
    do { id = `marko-h-${++n}` } while (document.getElementById(id))
    h.id = id
  }
}

function postReady(force: boolean) {
  const headings: HeadingInfo[] = []
  for (const h of headingEls) {
    const text = (h.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, LIMITS.headingText)
    if (!text) continue
    headings.push({ id: h.id, level: Number(h.tagName[1]) as 1 | 2 | 3, text })
    if (headings.length >= LIMITS.maxHeadings) break
  }
  const key = JSON.stringify(headings)
  if (!force && key === lastHeadingsKey) return
  lastHeadingsKey = key
  post({ type: "marko:ready", headings })
}

function emitActiveHeading() {
  let current: string | null = null
  for (const h of headingEls) {
    if (h.getBoundingClientRect().top <= 100) current = h.id
    else break
  }
  if (current === lastActiveHeading) return
  lastActiveHeading = current
  post({ type: "marko:active-heading", id: current })
}

/* ---------- 8. Code block, bảng, ảnh ---------- */

function copyText(text: string): boolean {
  const ta = document.createElement("textarea")
  ta.setAttribute("data-marko-ui", "")
  ta.setAttribute("aria-hidden", "true")
  ta.tabIndex = -1
  ta.value = text
  ta.style.cssText = "position:fixed;top:0;left:-9999px;opacity:0"
  const sel = window.getSelection()
  const saved = sel ? Array.from({ length: sel.rangeCount }, (_, i) => sel.getRangeAt(i)) : []
  const prevFocus = document.activeElement as HTMLElement | null
  document.body.appendChild(ta)
  let ok: boolean
  try {
    ta.select()
    ok = document.execCommand("copy")
  } catch { ok = false }
  ta.remove()
  if (sel) { sel.removeAllRanges(); saved.forEach((r) => sel.addRange(r)) }
  prevFocus?.focus?.({ preventScroll: true })
  return ok
}

function addCopyButtons(root: Element) {
  for (const pre of Array.from(root.querySelectorAll("pre"))) {
    if (pre.closest("[data-marko-ui]") || pre.querySelector(":scope > .marko-copy")) continue
    if (getComputedStyle(pre).position === "static") pre.style.position = "relative"
    const btn = document.createElement("button")
    btn.type = "button"
    btn.className = "marko-copy"
    btn.setAttribute("data-marko-ui", "")
    btn.setAttribute("aria-label", "Sao chép đoạn mã")
    btn.title = "Sao chép đoạn mã"
    btn.innerHTML = ICON_COPY
    btn.addEventListener("click", (e) => {
      e.stopPropagation()
      const ok = copyText(collectText(pre).text)
      btn.innerHTML = ok ? ICON_CHECK : ICON_COPY
      toast(ok ? "Đã sao chép đoạn mã" : "Không sao chép được, hãy chọn và sao chép thủ công")
      window.setTimeout(() => { btn.innerHTML = ICON_COPY }, 2000)
    })
    pre.appendChild(btn)
  }
}

function wrapTables(root: Element) {
  if (!root.hasAttribute("data-marko-root")) return // chỉ Markdown
  for (const table of Array.from(root.querySelectorAll("table"))) {
    if (table.parentElement?.hasAttribute("data-marko-wrap") || table.closest("[data-marko-ui]")) continue
    const wrap = document.createElement("div")
    wrap.setAttribute("data-marko-wrap", "")
    wrap.tabIndex = 0
    wrap.setAttribute("role", "region")
    wrap.setAttribute("aria-label", "Bảng, cuộn ngang để xem thêm")
    table.replaceWith(wrap)
    wrap.appendChild(table)
  }
}

const LOADABLE = /^(https?:|data:|blob:)/i

function replaceImage(img: HTMLImageElement) {
  if (img.hasAttribute("data-marko-failed") || img.closest("[data-marko-ui]") || !img.parentNode) return
  img.setAttribute("data-marko-failed", "")
  const box = document.createElement("span")
  box.className = "marko-img-fallback"
  box.setAttribute("data-marko-ui", "")
  box.setAttribute("role", "img")
  const alt = img.getAttribute("alt")?.trim()
  box.setAttribute("aria-label", alt ? `Ảnh không tải được: ${alt}` : "Ảnh không tải được")
  box.innerHTML = ICON_IMAGE
  const label = document.createElement("span")
  label.setAttribute("data-marko-ui", "")
  label.textContent = alt || "Ảnh không tải được"
  box.appendChild(label)
  img.parentNode.insertBefore(box, img)
  img.style.setProperty("display", "none", "important")
}

function checkImages(root: Element) {
  for (const img of Array.from(root.querySelectorAll("img"))) {
    if (img.hasAttribute("data-marko-failed")) continue
    const src = img.getAttribute("src") ?? ""
    if (!LOADABLE.test(src.trim()) || failedImages.has(img) || (img.complete && img.naturalWidth === 0)) replaceImage(img)
  }
}

function refreshStructure() {
  const root = getRoot()
  if (!root) return
  if (!editing) addCopyButtons(root) // nút nằm trong <pre> sẽ lọt vào khối sửa được
  wrapTables(root)
  checkImages(root)
  refreshHeadings()
}

/* ---------- 9. Click và link ---------- */

function scrollToElement(el: Element) {
  el.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" })
  const h = el as HTMLElement
  if (h.focus) {
    if (!h.hasAttribute("tabindex") && !/^(a|button|input|select|textarea)$/i.test(h.localName)) h.setAttribute("tabindex", "-1")
    h.focus({ preventScroll: true })
  }
}

function handleLink(a: Element, e: MouseEvent) {
  const raw = (a.getAttribute("href") ?? "").trim()
  if (!raw || raw.toLowerCase().startsWith("javascript:")) { e.preventDefault(); return }
  if (raw.startsWith("#")) {
    e.preventDefault()
    if (raw === "#" || raw === "#top") { window.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" }); return }
    let id = raw.slice(1)
    try { id = decodeURIComponent(id) } catch { /* giữ nguyên */ }
    const target = document.getElementById(id) ?? document.getElementsByName(id)[0]
    if (target) scrollToElement(target)
    return
  }
  const absolute = /^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith("//")
  if (absolute) {
    let url: URL | null
    try { url = new URL(raw, "https://invalid.example") } catch { url = null }
    if (url && /^(https?:|mailto:)$/.test(url.protocol)) {
      e.preventDefault()
      const win = window.open(raw.startsWith("//") ? `https:${raw}` : raw, "_blank", "noopener,noreferrer")
      if (win) win.opener = null
      return
    }
  }
  e.preventDefault()
  toast("Link này không mở được trong bản xem")
}

const INTERACTIVE = "button, [role=button], input, select, textarea, summary, label, [data-marko-ui]"

function onClick(e: MouseEvent) {
  const t = e.target
  const el = t instanceof Element ? t : t instanceof Node ? t.parentElement : null
  if (!el) return
  const link = el.closest("a[href], area[href]")
  if (link) {
    // Script của tài liệu đã xử lý click này thì không can thiệp. Khi sửa, link không mở (edit.ts chặn).
    if (!editing && !e.defaultPrevented) handleLink(link, e)
    return
  }
  if (el.closest(INTERACTIVE)) return
  const sel = window.getSelection()
  if (sel && !sel.isCollapsed) return
  if (e.detail === 0 && e.clientX === 0 && e.clientY === 0) return
  let best: { id: string; size: number } | null = null
  for (const [id, r] of resolved) {
    if (id === DRAFT_ID) continue
    const b = r.range.getBoundingClientRect()
    if (e.clientX < b.left - 1 || e.clientX > b.right + 1 || e.clientY < b.top - 1 || e.clientY > b.bottom + 1) continue
    const hit = textRects(r).some(
      (q) => e.clientX >= q.left - 1 && e.clientX <= q.right + 1 && e.clientY >= q.top - 1 && e.clientY <= q.bottom + 1,
    )
    const size = r.end - r.start
    if (hit && (!best || size < best.size)) best = { id, size }
  }
  if (best) post({ type: "marko:thread-click", id: best.id })
}

/* ---------- 10. Message từ cha ---------- */

const isStr = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0

function parseAnchor(v: unknown): Anchor | null {
  if (typeof v !== "object" || v === null) return null
  const a = v as Record<string, unknown>
  if (!isStr(a.exact, LIMITS.anchorExact) || !a.exact) return null
  if (!isStr(a.prefix, LIMITS.anchorContext) || !isStr(a.suffix, LIMITS.anchorContext)) return null
  if (!isInt(a.start) || !isInt(a.end) || a.end - a.start !== a.exact.length) return null
  return { exact: a.exact, prefix: a.prefix, suffix: a.suffix, start: a.start, end: a.end }
}

function parseParentMessage(data: unknown): ParentMessage | null {
  if (typeof data !== "object" || data === null) return null
  const m = data as Record<string, unknown>
  switch (m.type) {
    case "marko:set-anchors": {
      if (!Array.isArray(m.anchors) || m.anchors.length > LIMITS.maxAnchors) return null
      if (m.activeId !== null && !isStr(m.activeId, LIMITS.idLength)) return null
      const list: { id: string; anchor: Anchor }[] = []
      for (const item of m.anchors) {
        const it = item as Record<string, unknown> | null
        const anchor = it ? parseAnchor(it.anchor) : null
        if (!it || !isStr(it.id, LIMITS.idLength) || !anchor) return null
        list.push({ id: it.id, anchor })
      }
      return { type: "marko:set-anchors", anchors: list, activeId: m.activeId as string | null }
    }
    case "marko:edit-command":
      if (!["bold", "italic", "undo", "redo", "link"].includes(m.command as string) || !isStr(m.href, LIMITS.href)) return null
      return { type: m.type, command: m.command as EditCommand["command"], href: m.href }
    case "marko:focus-thread":
    case "marko:scroll-to-heading":
      return isStr(m.id, LIMITS.idLength) ? ({ type: m.type, id: m.id } as ParentMessage) : null
    default:
      return null
  }
}

function focusThread(id: string) {
  const r = resolved.get(id)
  if (!r) return
  const rects = textRects(r)
  if (rects.length === 0) { post({ type: "marko:thread-hidden", id }); return }
  const top = Math.min(...rects.map((q) => q.top))
  const bottom = Math.max(...rects.map((q) => q.bottom))
  let centre = bottom - top <= window.innerHeight * 0.8 ? (top + bottom) / 2 : (rects[0].top + rects[0].bottom) / 2
  let left = rects[0].left
  // File HTML hay có khung cuộn riêng (và bảng cuộn ngang): cuộn từng khung cha trước, rồi tới cửa sổ.
  for (let el = r.range.startContainer.parentElement; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    const style = getComputedStyle(el)
    const box = el.getBoundingClientRect()
    if (/auto|scroll/.test(style.overflowY) && el.scrollHeight > el.clientHeight) {
      const before = el.scrollTop
      el.scrollTop += centre - (box.top + box.height / 2)
      centre -= el.scrollTop - before
    }
    if (/auto|scroll/.test(style.overflowX) && el.scrollWidth > el.clientWidth && (left < box.left || left > box.right - 40)) {
      const before = el.scrollLeft
      el.scrollLeft += left - box.left - 24
      left -= el.scrollLeft - before
    }
  }
  window.scrollTo({ top: window.scrollY + centre - window.innerHeight / 2, behavior: reducedMotion() ? "auto" : "smooth" })
}

function onMessage(e: MessageEvent) {
  if (e.source !== window.parent || window.parent === window || !appOrigin || e.origin !== appOrigin) return
  const m = parseParentMessage(e.data)
  if (!m) return
  if (m.type === "marko:set-anchors") {
    anchors = new Map(m.anchors.map((a) => [a.id, a.anchor]))
    activeId = m.activeId
    if (initialized) resolveAll(true)
  } else if (m.type === "marko:focus-thread") {
    focusThread(m.id)
  } else if (m.type === "marko:edit-command") {
    runEdit?.(m)
  } else {
    const el = document.getElementById(m.id)
    if (el) scrollToElement(el)
  }
}

/* ---------- 11. Khởi động ---------- */

function isUiNode(n: Node): boolean {
  const el = n instanceof Element ? n : n.parentElement
  return !!el?.closest("[data-marko-ui]")
}

let mutTimer = 0
function onMutations(records: MutationRecord[]) {
  let relevant = false
  for (const r of records) {
    if (isUiNode(r.target)) continue
    if (r.type === "childList" && r.addedNodes.length + r.removedNodes.length > 0) {
      const all = [...Array.from(r.addedNodes), ...Array.from(r.removedNodes)]
      if (all.every((n) => n instanceof Element && n.hasAttribute("data-marko-ui"))) continue
    }
    relevant = true
    break
  }
  if (!relevant) return
  indexDirty = true
  window.clearTimeout(mutTimer)
  mutTimer = window.setTimeout(() => {
    refreshStructure()
    postReady(false)
    resolveAll(false)
    emitActiveHeading()
  }, 300)
}

function init() {
  if (initialized) return
  initialized = true
  refreshStructure()
  if (editing) runEdit = startEditing(post, toast)
  postReady(true)
  resolveAll(anchors.size > 0)
  emitActiveHeading()
  new MutationObserver(onMutations).observe(document.documentElement, { childList: true, subtree: true, characterData: true })
  document.addEventListener("selectionchange", scheduleSelection)
  window.addEventListener("scroll", onScrollOrResize, { passive: true, capture: true }) // capture: gồm cả khung cuộn con
  window.addEventListener("resize", onScrollOrResize)
  window.addEventListener("click", onClick)
  window.addEventListener("load", () => {
    indexDirty = true
    refreshStructure()
    postReady(false)
    resolveAll(false)
  })
}

window.addEventListener("message", onMessage)
window.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.altKey && e.code === "KeyM") {
    e.preventDefault()
    post({ type: "marko:comment-shortcut" })
  }
})
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init)
else init()
