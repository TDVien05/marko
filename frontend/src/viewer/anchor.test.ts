import { describe, expect, it } from "vitest"
import { collectText, createAnchor, offsetsToRange, rangeToOffsets, resolveAnchor } from "./anchor"

describe("anchor", () => {
  it("collectText bỏ script, style và data-marko-ui", () => {
    document.body.innerHTML = `<main><p>Xin <b>chào</b></p><script>x</script><button data-marko-ui>Copy</button><p>thế giới</p></main>`
    const idx = collectText(document.body)
    expect(idx.text).toBe("Xin chàothế giới")
  })

  it("createAnchor từ chối khoảng trắng và quá dài, không cắt đôi surrogate", () => {
    expect(createAnchor("a   b", 1, 4)).toBeNull()
    expect(createAnchor("x".repeat(2001), 0, 2001)).toBeNull()
    const text = "😀".repeat(80) + "abc" + "😀".repeat(80)
    const a = createAnchor(text, 160, 163)!
    expect(a.exact).toBe("abc")
    expect(a.prefix.length).toBe(64)
    expect(a.suffix.length).toBe(64)
    const odd = createAnchor("a" + "😀".repeat(40) + "XY" + "😀".repeat(40), 81, 83)!
    expect(odd.prefix.charCodeAt(0) & 0xfc00).not.toBe(0xdc00)
    expect(odd.suffix.charCodeAt(odd.suffix.length - 1) & 0xfc00).not.toBe(0xd800)
  })

  it("resolveAnchor: khớp tại chỗ, chọn theo ngữ cảnh, điểm bằng nhau là orphan", () => {
    const text = "aaa X bbb. ccc X ddd. eee X fff"
    const a = createAnchor(text, 15, 16)!
    expect(resolveAnchor("zz" + text, a)).toEqual({ start: 17, end: 18 })
    expect(resolveAnchor("X X", { exact: "X", prefix: "", suffix: "", start: 99, end: 100 })).toBeNull()
    expect(resolveAnchor("hello", { exact: "nope", prefix: "", suffix: "", start: 0, end: 4 })).toBeNull()
    expect(resolveAnchor("one two", { exact: "two", prefix: "", suffix: "", start: 0, end: 3 })).toEqual({ start: 4, end: 7 })
  })

  it("rangeToOffsets và offsetsToRange với biên là phần tử và node bị loại", () => {
    document.body.innerHTML = `<main><p id="a">Một đoạn</p>\n<p id="b">Đoạn hai</p><pre>code<button data-marko-ui>Copy</button></pre></main>`
    const idx = collectText(document.body)
    const a = document.getElementById("a")!
    const b = document.getElementById("b")!
    const r = document.createRange()
    r.setStart(a, 0)
    r.setEnd(b, 0) // triple-click kết thúc ở đầu khối kế
    expect(rangeToOffsets(idx, r)).toEqual({ start: 0, end: idx.text.indexOf("Đoạn hai") })
    const r2 = document.createRange()
    r2.selectNodeContents(document.querySelector("pre")!)
    const off = rangeToOffsets(idx, r2)!
    expect(idx.text.slice(off.start, off.end)).toBe("code")
    const back = offsetsToRange(idx, 2, 6)!
    expect(back.toString()).toBe(idx.text.slice(2, 6))
  })
})

describe("anchor: tìm lại, biên và round trip", () => {
  it("chuỗi lặp được chọn theo ngữ cảnh, sau khi chèn đầu văn bản thì tìm đúng chỗ mới", () => {
    const text = "Mục A: giá trị X. Mục B: giá trị X."
    const second = text.lastIndexOf("X")
    const a = createAnchor(text, second, second + 1)!
    expect(a.prefix.endsWith("Mục B: giá trị ")).toBe(true)
    expect(resolveAnchor(text, a)).toEqual({ start: second, end: second + 1 })
    expect(resolveAnchor("MỚI " + text, a)).toEqual({ start: second + 4, end: second + 5 })
  })

  it("điểm cao nhất bằng nhau thì orphan, không đoán", () => {
    expect(resolveAnchor("a-X-b c-X-d", { exact: "X", prefix: "-", suffix: "-", start: 0, end: 1 })).toBeNull()
  })

  it("vị trí cũ còn khớp exact và ngữ cảnh thì ưu tiên, dù có vị trí khác cùng điểm", () => {
    const text = "ab X cd ab X cd"
    const a = { exact: "X", prefix: "ab ", suffix: " cd", start: 3, end: 4 }
    expect(resolveAnchor(text, a)).toEqual({ start: 3, end: 4 })
    expect(resolveAnchor(text, { ...a, start: 11, end: 12 })).toEqual({ start: 11, end: 12 })
  })

  it("văn bản đã sửa thì trả null, không gắn vào đoạn gần giống", () => {
    const a = createAnchor("hello world", 6, 11)!
    expect(resolveAnchor("hello earth", a)).toBeNull()
    expect(resolveAnchor("hello WORLD", a)).toBeNull()
  })

  it("chèn đoạn trước thì anchor dịch đúng số đơn vị UTF-16", () => {
    const text = "Đoạn gốc cần góp ý."
    const a = createAnchor(text, 0, 8)!
    const inserted = "Đoạn mới chèn vào đầu. "
    expect(resolveAnchor(inserted + text, a)).toEqual({ start: inserted.length, end: inserted.length + 8 })
  })

  it("chọn qua nhiều thẻ inline: offset và text khớp", () => {
    document.body.innerHTML = `<main data-marko-root><p>Một <b>hai</b> <i>ba</i> bốn</p></main>`
    const idx = collectText(document.body)
    const range = document.createRange()
    range.setStart(document.querySelector("b")!.firstChild!, 0)
    range.setEnd(document.querySelector("i")!.firstChild!, 2)
    const off = rangeToOffsets(idx, range)!
    expect(idx.text.slice(off.start, off.end)).toBe("hai ba")
    expect(createAnchor(idx.text, off.start, off.end)?.exact).toBe("hai ba")
  })

  it("chọn qua các ô bảng: không thêm dấu phân cách giữa các ô", () => {
    document.body.innerHTML = `<main data-marko-root><table><tr><td>A1</td><td>B1</td></tr><tr><td>A2</td><td>B2</td></tr></table></main>`
    const idx = collectText(document.body)
    expect(idx.text).toBe("A1B1A2B2")
    const range = document.createRange()
    range.setStart(document.querySelectorAll("td")[1].firstChild!, 0)
    range.setEnd(document.querySelectorAll("td")[2].firstChild!, 1)
    const off = rangeToOffsets(idx, range)!
    expect(idx.text.slice(off.start, off.end)).toBe("B1A")
  })

  it("chọn trong code block không lấy nút copy", () => {
    document.body.innerHTML = `<main data-marko-root><pre><code>let x = 1</code><button data-marko-ui>Sao chép</button></pre></main>`
    const idx = collectText(document.body)
    expect(idx.text).toBe("let x = 1")
    const range = document.createRange()
    range.selectNodeContents(document.querySelector("code")!)
    const off = rangeToOffsets(idx, range)!
    expect(createAnchor(idx.text, off.start, off.end)?.exact).toBe("let x = 1")
  })

  it("biên là phần tử: chọn cả nội dung phần tử và khoảng trống trước/sau", () => {
    document.body.innerHTML = `<main data-marko-root><p id="a">Một</p><p id="b">Hai</p></main>`
    const idx = collectText(document.body)
    const range = document.createRange()
    range.setStart(document.getElementById("a")!, 0)
    range.setEnd(document.getElementById("a")!, 1)
    expect(rangeToOffsets(idx, range)).toEqual({ start: 0, end: 3 })
    const collapsed = document.createRange()
    collapsed.setStart(document.getElementById("b")!, 0)
    expect(rangeToOffsets(idx, collapsed)).toBeNull()
  })

  it("script, style, template và data-marko-ui không làm lệch offset", () => {
    document.body.innerHTML = `<main data-marko-root><script>var s = "BỎ QUA"</script><style>p{}</style><template>MẪU</template><button data-marko-ui>Copy</button><p>Mục tiêu</p></main>`
    const idx = collectText(document.body)
    expect(idx.text).toBe("Mục tiêu")
    const a = createAnchor(idx.text, 4, 8)!
    expect(a.exact).toBe("tiêu")
    expect(offsetsToRange(idx, 4, 8)!.toString()).toBe("tiêu")
  })

  it("surrogate pair không bị cắt ở biên của vùng chọn, prefix và suffix", () => {
    const text = "a😀bc😁d"
    // Vùng bắt đầu giữa pair thì lùi về đầu pair; kết thúc giữa pair thì tiến tới cuối pair.
    expect(createAnchor(text, 2, 4)?.exact).toBe("😀b")
    expect(createAnchor(text, 1, 3)?.exact).toBe("😀")
    expect(createAnchor(text, 0, 2)?.exact).toBe("a😀")
    const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff
    const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff
    const big = "x😀y😁z".repeat(30)
    for (let s = 0; s < big.length; s++) {
      for (let e = s + 1; e <= Math.min(big.length, s + 4); e++) {
        const a = createAnchor(big, s, e)
        if (!a) continue
        if (a.prefix) expect(isLow(a.prefix.charCodeAt(0))).toBe(false)
        if (a.suffix) expect(isHigh(a.suffix.charCodeAt(a.suffix.length - 1))).toBe(false)
        expect(isLow(a.exact.charCodeAt(0))).toBe(false)
        expect(isHigh(a.exact.charCodeAt(a.exact.length - 1))).toBe(false)
      }
    }
  })

  it("tiếng Việt NFC và NFD đều round trip trong cùng dạng", () => {
    const nfc = "Tiếng Việt: chào các bạn, đường phố Hà Nội."
    for (const form of ["NFC", "NFD"] as const) {
      const text = nfc.normalize(form)
      const exact = "chào các bạn".normalize(form)
      const s = text.indexOf(exact)
      expect(s).toBeGreaterThanOrEqual(0)
      const a = createAnchor(text, s, s + exact.length)!
      expect(a.exact).toBe(exact)
      expect(resolveAnchor(text, a)).toEqual({ start: s, end: s + exact.length })
    }
  })

  it("đúng 2000 đơn vị UTF-16 được nhận, 2001 bị từ chối, cả với emoji", () => {
    expect(createAnchor("a".repeat(2000), 0, 2000)?.exact.length).toBe(2000)
    expect(createAnchor("a".repeat(2001), 0, 2001)).toBeNull()
    const emoji2000 = "😀".repeat(1000)
    expect(createAnchor(emoji2000, 0, 2000)?.exact.length).toBe(2000)
    expect(resolveAnchor(emoji2000, createAnchor(emoji2000, 0, 2000)!)).toEqual({ start: 0, end: 2000 })
    expect(createAnchor("😀".repeat(1001), 0, 2002)).toBeNull()
  })

  it("vùng chỉ có khoảng trắng bị bỏ qua, vùng có chữ giữ nguyên khoảng trắng", () => {
    expect(createAnchor("   \n\t  ", 0, 7)).toBeNull()
    expect(createAnchor("a \n b", 1, 4)).toBeNull()
    expect(createAnchor("  a  ", 0, 5)?.exact).toBe("  a  ")
    expect(createAnchor("a\u0000b", 0, 3)).toBeNull()
  })

  it("createAnchor -> resolveAnchor -> offsetsToRange cho cùng text, kể cả nhiều thẻ và emoji", () => {
    document.body.innerHTML = `<main data-marko-root><h1>Tiêu đề</h1><p>Một <em>đoạn</em> có 😀 emoji và <a href="#x">liên kết</a>.</p><pre><code>x = 1</code><button data-marko-ui>Copy</button></pre></main>`
    const idx = collectText(document.body)
    for (const target of ["đoạn có 😀 emoji", "liên kết.", "Tiêu đề", "x = 1"]) {
      const start = idx.text.indexOf(target)
      expect(start).toBeGreaterThanOrEqual(0)
      const a = createAnchor(idx.text, start, start + target.length)!
      const pos = resolveAnchor(idx.text, a)!
      expect(pos).toEqual({ start, end: start + target.length })
      const range = offsetsToRange(idx, pos.start, pos.end)!
      expect(range.toString()).toBe(target)
      expect(rangeToOffsets(idx, range)).toEqual(pos)
    }
  })
})
