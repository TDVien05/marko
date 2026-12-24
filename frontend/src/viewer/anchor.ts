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

/** Thuật toán SPEC 6.4. Điểm cao nhất bị trùng thì trả null, không đoán. */
export function resolveAnchor(text: string, anchor: Anchor): { start: number; end: number } | null {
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
  if (found.length === 0) return null
  // Bước 4: đúng một vị trí thì dùng luôn.
  if (found.length === 1) return { start: found[0], end: found[0] + len }
  // Bước 3 và 4: chấm điểm, chọn điểm cao nhất nếu duy nhất.
  let best = -1
  let bestPos = -1
  let tie = false
  for (const pos of found) {
    const before = text.slice(Math.max(0, pos - prefix.length), pos)
    const after = text.slice(pos + len, pos + len + suffix.length)
    const score = commonSuffixLen(before, prefix) + commonPrefixLen(after, suffix)
    if (score > best) {
      best = score
      bestPos = pos
      tie = false
    } else if (score === best) {
      tie = true
    }
  }
  // Bước 5: điểm cao nhất trùng thì orphan.
  return tie ? null : { start: bestPos, end: bestPos + len }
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
