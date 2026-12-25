/**
 * Chuẩn bị HTML dán từ Word, Google Docs hoặc web. Định dạng ngoài danh sách cho phép do schema của trình sửa bỏ;
 * ở đây chỉ sửa những chỗ schema hiểu sai. DOMParser tạo tài liệu trơ: không chạy script, không tải ảnh.
 */
export function cleanPastedHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html")
  doc.querySelectorAll("style, script, title").forEach((e) => e.remove())
  // Google Docs bọc mọi thứ trong <b style="font-weight:normal">.
  doc.querySelectorAll("b, strong").forEach((e) => {
    if (/font-weight:\s*(normal|400)/i.test(e.getAttribute("style") ?? "")) e.replaceWith(...e.childNodes)
  })
  // Markdown không gộp được ô bảng.
  doc.querySelectorAll("td, th").forEach((e) => { e.removeAttribute("colspan"); e.removeAttribute("rowspan") })
  wordLists(doc)
  return doc.body.innerHTML
}

/** Word dán mục danh sách thành <p style="mso-list:l0 level1 lfo1"> kèm ký hiệu nằm trong chữ. */
function wordLists(doc: Document) {
  let stack: Element[] = [] // danh sách đang mở ở từng cấp
  doc.querySelectorAll('p[style*="mso-list"]').forEach((p) => {
    const m = /mso-list:\s*\S+\s+level(\d+)/i.exec(p.getAttribute("style") ?? "")
    if (!m) return
    const marker = [...p.querySelectorAll("span")].find((s) => /mso-list:\s*ignore/i.test(s.getAttribute("style") ?? ""))
    const tag = /^\s*[\da-z]{1,4}[.)]/i.test(marker?.textContent ?? "") ? "ol" : "ul"
    marker?.remove()
    if (p.previousElementSibling !== stack[0]) stack = []
    const level = Math.min(Number(m[1]), stack.length + 1)
    stack.length = Math.min(stack.length, level)
    if (stack[level - 1]?.localName !== tag) {
      const list = doc.createElement(tag)
      if (level === 1) p.before(list)
      else stack[level - 2].lastElementChild!.append(list)
      stack[level - 1] = list
    }
    const li = doc.createElement("li")
    stack[level - 1].append(li)
    li.append(p)
  })
}
