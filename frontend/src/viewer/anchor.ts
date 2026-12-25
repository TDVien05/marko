// Hàm thuần cho anchor. Không đụng tới message. Xem docs/ARCHITECTURE.md mục 7 và SPEC mục 6.4.
import { LIMITS, type Anchor } from "./protocol"

export type TextIndex = { text: string; nodes: { node: Text; start: number }[] }

const NUL = "\u0000"
const EXCLUDED_TAGS = new Set(["script", "style", "noscript", "template"])

function isExcluded(el: Element): boolean {
  return EXCLUDED_TAGS.has(el.localName) || el.hasAttribute("data-marko-ui")
}

/** Hàm duy nhất tạo chuỗi văn bản, dùng cho cả tạo và tìm anchor. */
export function collectText(root: Element): TextIndex {
  const doc = root.ownerDocument
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (n.nodeType === 3) return NodeFilter.FILTER_ACCEPT
      return isExcluded(n as Element) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP
    },
  })
  const parts: string[] = []
  const nodes: TextIndex["nodes"] = []
  let len = 0
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const data = (n as Text).data
    if (!data) continue
    nodes.push({ node: n as Text, start: len })
    parts.push(data)
    len += data.length
  }
  return { text: parts.join(""), nodes }
}

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff

/** Tạo anchor từ vùng [start, end) của chuỗi. null nếu rỗng, chỉ có khoảng trắng hoặc quá dài. */
export function createAnchor(text: string, start: number, end: number): Anchor | null {
  if (!Number.isInteger(start) || !Number.isInteger(end)) return null
  if (start < 0 || end > text.length || start >= end) return null
  // Không để vùng chọn cắt đôi surrogate pair.
  if (start > 0 && isLow(text.charCodeAt(start)) && isHigh(text.charCodeAt(start - 1))) start--
  if (end < text.length && isLow(text.charCodeAt(end)) && isHigh(text.charCodeAt(end - 1))) end++
  if (end - start > LIMITS.anchorExact) return null
  const exact = text.slice(start, end)
  if (/^\s*$/.test(exact) || exact.includes(NUL)) return null
  let prefix = text.slice(Math.max(0, start - LIMITS.anchorContext), start)
  if (prefix && isLow(prefix.charCodeAt(0))) prefix = prefix.slice(1)
  let suffix = text.slice(end, end + LIMITS.anchorContext)
  if (suffix && isHigh(suffix.charCodeAt(suffix.length - 1))) suffix = suffix.slice(0, -1)
  return { exact, prefix: prefix.split(NUL).join(""), suffix: suffix.split(NUL).join(""), start, end }
}

function commonSuffixLen(a: string, b: string): number {
  let i = 0
  while (i < a.length && i < b.length && a.charCodeAt(a.length - 1 - i) === b.charCodeAt(b.length - 1 - i)) i++
  return i
}
function commonPrefixLen(a: string, b: string): number {
  let i = 0
  while (i < a.length && i < b.length && a.charCodeAt(i) === b.charCodeAt(i)) i++
  return i
}

type Pos = { start: number; end: number }

// Mốc 16 ký tự nguyên văn, độ giống tối thiểu, độ dài exact có ngữ cảnh riêng, số mốc tối đa, độ chênh với ứng viên thứ hai.
const EDGE = 16
const OWN = 32
const SIM_BOTH = 0.6
const SIM_ONE = 0.8
const NEIGHBOUR = 8
const GAP = 0.15
const MAX_HITS = 50
// Điểm thêm khi một phía ngữ cảnh còn nguyên, độ chênh tối thiểu khi không phía nào còn nguyên, độ dài chỗ cũ tối đa sau khi sửa.
const INTACT = 64
const MARGIN = 8
const PLACE = 200

/** Độ giống 1 - Levenshtein / max, sau khi cắt phần đầu và cuối chung. Đoạn dài so theo từ. */
function similarity(a: string, b: string): number {
  const unit = (s: string) => (a.length > 200 ? s.match(/\S+/g) ?? [] : Array.from(s))
  let x = unit(a)
  let y = unit(b)
  const max = Math.max(x.length, y.length)
  let i = 0
  while (i < x.length && i < y.length && x[i] === y[i]) i++
  let j = 0
  while (j < x.length - i && j < y.length - i && x[x.length - 1 - j] === y[y.length - 1 - j]) j++
  x = x.slice(i, x.length - j)
  y = y.slice(i, y.length - j)
  const row = Array.from({ length: y.length + 1 }, (_, k) => k)
  for (let r = 1; r <= x.length; r++) {
    let diag = row[0]
    row[0] = r
    for (let c = 1; c <= y.length; c++) {
      const up = row[c]
      row[c] = Math.min(up + 1, row[c - 1] + 1, diag + (x[r - 1] === y[c - 1] ? 0 : 1))
      diag = up
    }
  }
  return 1 - row[y.length] / max
}

function hits(text: string, lit: string): number[] {
  const out: number[] = []
  for (let i = text.indexOf(lit); i !== -1 && out.length <= MAX_HITS; i = text.indexOf(lit, i + 1)) out.push(i)
  return out.length > MAX_HITS ? [] : out
}

/** Độ khớp ngữ cảnh: ký tự chung với prefix ngay trước start và với suffix ngay sau end. */
function contextScore(text: string, start: number, end: number, { prefix, suffix }: Anchor): number {
  return (
    commonSuffixLen(text.slice(Math.max(0, start - prefix.length), start), prefix) +
    commonPrefixLen(text.slice(end, end + suffix.length), suffix)
  )
}

/** Tìm gần đúng: đoạn bị sửa nhưng hai biên còn nguyên. Điểm cao nhất kém ứng viên khác dưới GAP thì null. */
function fuzzy(text: string, anchor: Anchor): Pos | null {
  const { exact, prefix, suffix } = anchor
  const len = exact.length
  const own = len >= OWN
  const pre = prefix.slice(-EDGE)
  const suf = suffix.slice(0, EDGE)
  const add = (m: Map<number, boolean>, p: number, ctx: boolean) => m.set(p, ctx || !!m.get(p))
  const starts = new Map<number, boolean>() // vị trí -> có từ ngữ cảnh
  if (own) for (const p of hits(text, exact.slice(0, EDGE))) add(starts, p, false)
  if (pre.length < EDGE) {
    if (text.startsWith(pre)) add(starts, pre.length, true)
  } else for (const p of hits(text, pre)) add(starts, p + EDGE, true)
  const cands: (Pos & { score: number })[] = []
  for (const [s, sctx] of starts) {
    // Luật "đã bị xoá": đoạn đã mất thì phần sau nó trông giống suffix.
    const after = text.slice(s, s + 80).trimStart()
    const d = commonPrefixLen(after, suffix.trimStart())
    if (d >= NEIGHBOUR && d > commonPrefixLen(after, exact.trimStart())) continue
    const win = text.slice(s, s + Math.ceil(len / SIM_BOTH) + EDGE)
    const ends = new Map<number, boolean>()
    if (own) for (const p of hits(win, exact.slice(-EDGE))) add(ends, s + p + EDGE, false)
    if (suf.length < EDGE) {
      if (win.endsWith(suf) && s + win.length === text.length) add(ends, text.length - suf.length, true)
    } else for (const p of hits(win, suf)) add(ends, s + p, true)
    for (const [e, ectx] of ends) {
      if ((!sctx && !ectx) || e - s < len * SIM_BOTH) continue
      const before = text.slice(Math.max(0, e - 80), e).trimEnd()
      const dp = commonSuffixLen(before, prefix.trimEnd())
      if (dp >= NEIGHBOUR && dp > commonSuffixLen(before, exact.trimEnd())) continue
      const sim = similarity(exact, text.slice(s, e))
      if (sim < (sctx && ectx ? SIM_BOTH : SIM_ONE)) continue
      cands.push({ start: s, end: e, score: sim + contextScore(text, s, e, anchor) / (prefix.length + suffix.length || 1) })
    }
  }
  cands.sort((x, y) => y.score - x.score)
  const best = cands[0]
  if (!best || cands.some((c) => (c.end <= best.start || c.start >= best.end) && best.score - c.score < GAP)) return null
  return { start: best.start, end: best.end }
}

/** contextScore cộng INTACT nếu trọn prefix hoặc trọn suffix còn nguyên: sửa một phía không làm chỗ thật thua bản giống hệt. */
function placeScore(text: string, start: number, end: number, anchor: Anchor): number {
  const { prefix, suffix } = anchor
  const intact =
    (prefix.length >= EDGE && text.startsWith(prefix, start - prefix.length)) ||
    (suffix.length >= EDGE && text.startsWith(suffix, end))
  return contextScore(text, start, end, anchor) + (intact ? INTACT : 0)
}

/** Các vùng nằm giữa đuôi prefix và đầu suffix mà không còn là exact: đoạn cũ có thể đã được sửa tại đây. */
function editedPlaces(text: string, anchor: Anchor): (Pos & { score: number })[] {
  const { exact, prefix, suffix } = anchor
  const pre = prefix.slice(-EDGE)
  const suf = suffix.slice(0, EDGE)
  const out: (Pos & { score: number })[] = []
  let lit = pre
  let at = pre ? hits(text, lit) : [0] // không có ngữ cảnh: đoạn nằm sát đầu file, tương tự với suf ở cuối file
  if (at.length === 0) at = hits(text, (lit = prefix)) // quá nhiều chỗ khớp 16 ký tự: thử trọn prefix
  for (const p of at) {
    const start = p + lit.length
    if (text.startsWith(exact, start)) continue
    const win = text.slice(start, start + Math.max(PLACE, Math.ceil(exact.length / SIM_BOTH)) + EDGE)
    const end = suf ? start + win.indexOf(suf) : text.length
    if (end < start || end > start + win.length || text.slice(start, end).endsWith(exact)) continue
    out.push({ start, end, score: placeScore(text, start, end, anchor) })
  }
  return out
}

/** Thuật toán SPEC 6.4. Không đủ chắc thì trả null, không đoán. */
export function resolveAnchor(text: string, anchor: Anchor): Pos | null {
  const { exact, prefix, suffix } = anchor
  if (!exact) return null
  const len = exact.length
  // Bước 1: vị trí cũ còn khớp cả exact, prefix, suffix.
  const { start, end } = anchor
  if (
    Number.isInteger(start) && start >= 0 && end === start + len && end <= text.length &&
    text.startsWith(exact, start) &&
    text.slice(Math.max(0, start - prefix.length), start) === prefix &&
    text.slice(end, end + suffix.length) === suffix
  ) {
    return { start, end }
  }
  // Bước 2: mọi vị trí của exact (cho phép chồng lấn).
  const found: number[] = []
  for (let i = text.indexOf(exact); i !== -1; i = text.indexOf(exact, i + 1)) found.push(i)
  if (found.length === 0) return fuzzy(text, anchor)
  // Bước 3 và 4: chấm điểm, chọn điểm cao nhất nếu duy nhất.
  let best = -Infinity
  let bestPos = -1
  let second = -Infinity
  for (const pos of found) {
    const score = placeScore(text, pos, pos + len, anchor)
    if (score > best) {
      second = best
      best = score
      bestPos = pos
    } else second = Math.max(second, score)
  }
  // Chỗ cũ khớp ngữ cảnh hơn mọi bản còn nguyên văn thì đoạn được góp ý là chỗ đó và đã bị sửa: trả nó hoặc orphan,
  // không nhảy sang bản giống hệt. Vùng rỗng mà exact chỉ còn một bản thì coi là đoạn được chuyển chỗ.
  const places = editedPlaces(text, anchor).filter((p) =>
    (p.end > p.start || found.length > 1) && (p.score > best || (p.score === best && p.start === start)))
  if (places.length > 0) {
    const top = Math.max(...places.map((p) => p.score))
    const tops = places.filter((p) => p.score === top)
    const place = tops.find((p) => p.start === start) ?? (tops.length === 1 ? tops[0] : null)
    return place && similarity(exact, text.slice(place.start, place.end)) >= SIM_BOTH ? { start: place.start, end: place.end } : null
  }
  // Bước 5: trùng điểm, hoặc không phía ngữ cảnh nào còn nguyên mà điểm sát nhau, thì orphan.
  if (best === second || (best < INTACT && best - second < MARGIN)) return null
  // exact ngắn cần ngữ cảnh, nếu không thì cụm bị xoá sẽ nhảy sang chỗ khác có cùng chữ.
  if (len < OWN && best < Math.min(EDGE, prefix.length + suffix.length)) return fuzzy(text, anchor)
  return { start: bestPos, end: bestPos + len }
}

const nodeMapCache = new WeakMap<TextIndex, Map<Text, number>>()
function nodeMap(index: TextIndex): Map<Text, number> {
  let m = nodeMapCache.get(index)
  if (!m) {
    m = new Map()
    index.nodes.forEach((n, i) => m!.set(n.node, i))
    nodeMapCache.set(index, m)
  }
  return m
}

/** Vị trí chuỗi của một điểm biên (container, offset), container là text node hoặc phần tử. */
function pointToOffset(index: TextIndex, container: Node, offset: number): number {
  if (container.nodeType === 3) {
    const i = nodeMap(index).get(container as Text)
    if (i !== undefined) {
      const entry = index.nodes[i]
      return entry.start + Math.max(0, Math.min(offset, entry.node.data.length))
    }
  }
  // Container là phần tử hoặc text bị loại: vị trí = tổng độ dài text nằm trước điểm biên.
  // Dùng chung cho đầu và cuối vùng chọn nên vùng chọn bắt đầu/kết thúc trong node bị loại tự được co lại.
  const doc = container.ownerDocument ?? (container as Document)
  const r = doc.createRange()
  r.setStart(container, offset)
  r.collapse(true)
  let lo = 0
  let hi = index.nodes.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (r.comparePoint(index.nodes[mid].node, 0) < 0) lo = mid + 1
    else hi = mid
  }
  return lo < index.nodes.length ? index.nodes[lo].start : index.text.length
}

export function rangeToOffsets(index: TextIndex, range: Range): { start: number; end: number } | null {
  if (range.collapsed) return null
  const start = pointToOffset(index, range.startContainer, range.startOffset)
  const end = pointToOffset(index, range.endContainer, range.endOffset)
  return end > start ? { start, end } : null
}

function nodeAt(index: TextIndex, pos: number): number {
  let lo = 0
  let hi = index.nodes.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (index.nodes[mid].start <= pos) lo = mid
    else hi = mid - 1
  }
  return lo
}

export function offsetsToRange(index: TextIndex, start: number, end: number): Range | null {
  if (!Number.isInteger(start) || !Number.isInteger(end)) return null
  if (index.nodes.length === 0 || start < 0 || end <= start || end > index.text.length) return null
  const a = index.nodes[nodeAt(index, start)]
  const b = index.nodes[nodeAt(index, end - 1)]
  const range = a.node.ownerDocument.createRange()
  range.setStart(a.node, start - a.start)
  range.setEnd(b.node, end - b.start)
  return range
}

/** Bỏ khoảng trắng đầu và cuối vùng chọn (ví dụ triple-click kéo theo xuống dòng của khối kế). */
export function trimOffsets(text: string, start: number, end: number): { start: number; end: number } {
  while (start < end && /\s/.test(text[start])) start++
  while (end > start && /\s/.test(text[end - 1])) end--
  return { start, end }
}
