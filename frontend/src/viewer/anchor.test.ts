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

// Văn bản sửa: mỗi đoạn cách nhau bằng dòng trống. Anchor lấy đúng cả đoạn.
const PARAS = [
  "Đoạn đầu tiên nói về kế hoạch năm nay và các mốc chính đã thống nhất.",
  "Đoạn thứ hai nói về ngân sách, có con số cụ thể là 120 triệu đồng cho quý này.",
  "Đoạn thứ ba kết luận và đề xuất bước tiếp theo cho nhóm trong tuần tới.",
]
const join = (ps: string[]) => ps.join("\n\n")
const offsetOf = (ps: string[], i: number) => ps.slice(0, i).reduce((n, p) => n + p.length + 2, 0)
const anchorAt = (ps: string[], i: number) => {
  const s = offsetOf(ps, i)
  return createAnchor(join(ps), s, s + ps[i].length)!
}
const spanOf = (text: string, pos: { start: number; end: number } | null) => (pos ? text.slice(pos.start, pos.end) : null)

describe("anchor: sửa nhẹ vẫn tìm đúng đoạn", () => {
  it("sửa vài chữ trong đoạn", () => {
    const a = anchorAt(PARAS, 1)
    const edited = [PARAS[0], PARAS[1].replace("120 triệu", "150 triệu"), PARAS[2]]
    const text = join(edited)
    expect(spanOf(text, resolveAnchor(text, a))).toBe(edited[1])
  })

  it("sửa đầu đoạn", () => {
    const a = anchorAt(PARAS, 1)
    const edited = [PARAS[0], PARAS[1].replace("Đoạn thứ hai nói", "Đoạn thứ hai bàn"), PARAS[2]]
    const text = join(edited)
    expect(spanOf(text, resolveAnchor(text, a))).toBe(edited[1])
  })

  it("đoạn ở đầu file", () => {
    const a = anchorAt(PARAS, 0)
    const edited = [PARAS[0].replace("kế hoạch năm nay", "kế hoạch năm sau"), PARAS[1], PARAS[2]]
    const text = join(edited)
    expect(spanOf(text, resolveAnchor(text, a))).toBe(edited[0])
  })

  it("đoạn ở cuối file", () => {
    const a = anchorAt(PARAS, 2)
    const edited = [PARAS[0], PARAS[1], PARAS[2].replace("bước tiếp theo", "các bước tiếp theo")]
    const text = join(edited)
    expect(spanOf(text, resolveAnchor(text, a))).toBe(edited[2])
  })

  it("emoji trong đoạn đổi thì vẫn tìm đúng đoạn", () => {
    const ps = ["Ghi chú 😀 quan trọng: nộp bài trước thứ sáu hằng tuần cho trưởng nhóm.", "Đoạn khác không liên quan."]
    const a = anchorAt(ps, 0)
    const edited = [ps[0].replace("😀", "😁"), ps[1]]
    const text = join(edited)
    expect(spanOf(text, resolveAnchor(text, a))).toBe(edited[0])
  })

  it("sửa gần cuối đoạn, đoạn trước có cùng phần đuôi: vẫn tìm được", () => {
    const p0 = "Ghi chú đầu tiên về việc nộp bài đúng hạn mỗi tuần cho nhóm."
    const p1 = "Ghi chú thứ hai về việc chấm điểm theo tiêu chí rõ ràng cho nhóm."
    const edited = p1.replace("rõ ràng", "cụ thể")
    const text = join([p0, edited])
    expect(spanOf(text, resolveAnchor(text, anchorAt([p0, p1], 1)))).toBe(edited)
  })

  it("cụm ngắn '7 ngày' đổi thành '14 ngày' khi ngữ cảnh còn", () => {
    const old = "Hạn nộp là 7 ngày sau khi nhận việc."
    const a = createAnchor(old, 11, 17)!
    expect(a.exact).toBe("7 ngày")
    const text = "Hạn nộp là 14 ngày sau khi nhận việc."
    expect(spanOf(text, resolveAnchor(text, a))).toBe("14 ngày")
  })
})

describe("anchor: đoạn đã bị xoá hoặc thay thì thành orphan", () => {
  it("xoá đoạn: trả null", () => {
    const a = anchorAt(PARAS, 1)
    expect(resolveAnchor(join([PARAS[0], PARAS[2]]), a)).toBeNull()
  })

  it("thay bằng câu khác hẳn: trả null", () => {
    const a = anchorAt(PARAS, 1)
    const text = join([PARAS[0], "Hôm nay trời mưa to ở thành phố và nhiều tuyến đường bị ngập nước.", PARAS[2]])
    expect(resolveAnchor(text, a)).toBeNull()
  })

  it("xoá dòng đầu, giữa, cuối của danh sách theo mẫu: trả null", () => {
    const items = ["- Mục một: 10 ngày", "- Mục hai: 20 ngày", "- Mục ba: 30 ngày", "- Mục bốn: 40 ngày"]
    const head = "Danh sách thời hạn:\n"
    const full = head + items.join("\n") + "\n\nHết danh sách."
    for (let i = 0; i < items.length; i++) {
      const s = head.length + items.slice(0, i).reduce((n, it) => n + it.length + 1, 0)
      const a = createAnchor(full, s, s + items[i].length)!
      const without = items.filter((_, j) => j !== i)
      expect(resolveAnchor(head + without.join("\n") + "\n\nHết danh sách.", a), `xoá dòng ${i + 1}`).toBeNull()
    }
  })

  it("xoá một dòng và sửa dòng kế bên: trả null", () => {
    const items = ["- Mục một: 10 ngày", "- Mục hai: 20 ngày", "- Mục ba: 30 ngày", "- Mục bốn: 40 ngày"]
    const head = "Danh sách thời hạn:\n"
    const full = head + items.join("\n") + "\n\nHết danh sách."
    const s = head.length + items[0].length + 1
    const a = createAnchor(full, s, s + items[1].length)!
    const text = head + [items[0], "- Mục ba: 35 ngày", items[3]].join("\n") + "\n\nHết danh sách."
    expect(resolveAnchor(text, a)).toBeNull()
  })

  it("hai bản sao có cùng ngữ cảnh cùng bị sửa: trả null, không đoán", () => {
    // W giữ cho mọi bản sao có cùng 64 ký tự trước và sau; sửa cả hai bản sao giống nhau.
    const W = "Điều khoản thanh toán chung áp dụng cho mọi hợp đồng của công ty: "
    const P = "Khoản thanh toán trong 30 ngày kể từ ngày nhận hoá đơn."
    const P2 = P.replace("30 ngày", "45 ngày")
    const original = W + P + W + P + W + P
    const s = W.length + P.length + W.length
    const a = createAnchor(original, s, s + P.length)!
    const edited = W + P2 + W + P2 + W + P2
    expect(resolveAnchor(edited, a)).toBeNull()
  })

  it("cụm ngắn bị xoá, mục khác có cùng cụm nhưng câu khác hẳn: trả null", () => {
    const old = "Hạn nộp hồ sơ là 7 ngày kể từ hôm nay.\n\nTrong 7 ngày đầu tiên thì được hỗ trợ."
    const s = old.indexOf("7 ngày")
    const a = createAnchor(old, s, s + 6)!
    const text = "Hạn nộp hồ sơ là kể từ hôm nay.\n\nTrong 7 ngày đầu tiên thì được hỗ trợ."
    expect(resolveAnchor(text, a)).toBeNull()
  })
})

describe("anchor: biên kết quả và hiệu năng", () => {
  it("kết quả tìm gần đúng không cắt đôi surrogate", () => {
    // Đoạn được anchor bắt đầu và kết thúc bằng emoji, hai đoạn hàng xóm dày emoji và kết thúc khác hẳn.
    const before = "Đoạn đầu 😀😁🙂🎉 dày emoji 😀😁 kết thúc bằng chữ khác biệt."
    const target = "😀 Bài nộp số một 😁 cần chấm lại theo tiêu chí 🎉 mới nhất 🙂 trước thứ sáu."
    const after = "Đoạn sau 🎉😀🙂 cũng dày emoji 😁🎉 kết thúc khác hẳn nữa."
    const ps = [before, target, after]
    const a = anchorAt(ps, 1)
    const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff
    const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff
    for (const [from, to] of [["chấm lại", "chấm mới"], ["tiêu chí", "tiêu chuẩn"], ["mới nhất", "cũ nhất"]]) {
      const edited = ps.map((p, j) => (j === 1 ? p.replace(from, to) : p))
      const text = join(edited)
      const pos = resolveAnchor(text, a)
      if (!pos) throw new Error(`sửa "${from}" làm đoạn thành orphan`)
      if (pos.start > 0) expect(isLow(text.charCodeAt(pos.start)) && isHigh(text.charCodeAt(pos.start - 1)), from).toBe(false)
      if (pos.end < text.length) expect(isLow(text.charCodeAt(pos.end)) && isHigh(text.charCodeAt(pos.end - 1)), from).toBe(false)
      expect(text.slice(pos.start, pos.end)).toBe(edited[1])
    }
  })

  it("500 anchor trên 2 MB, mỗi đoạn được anchor bị sửa một chỗ: dưới 5 giây và không gắn sai", () => {
    // Sinh văn bản xác định (LCG cố định) để mỗi lần chạy giống nhau và không lặp theo chu kỳ.
    let seed = 20240601
    const rnd = () => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
      return seed / 2 ** 32
    }
    const letters = "bcdghklmnpqrstvxaeiouyăâêôơưđ"
    const vocab = Array.from({ length: 3000 }, () => {
      let w = ""
      for (let n = 2 + Math.floor(rnd() * 5); n > 0; n--) w += letters[Math.floor(rnd() * letters.length)]
      return w
    })
    const para = () => {
      let out = ""
      while (out.length < 400) out += vocab[Math.floor(rnd() * vocab.length)] + " "
      return out.trim() + "."
    }
    const base = Array.from({ length: Math.ceil((2 << 20) / 402) }, para)
    const anchored = Array.from({ length: 500 }, (_, k) => k * 10)
    const anchors = anchored.map((i) => anchorAt(base, i))
    // Sửa một từ trong mỗi đoạn được anchor, giữ nguyên vị trí các đoạn còn lại.
    const edited = base.map((p, i) => (anchored.includes(i) ? p.replace(/ \S+ /, " sửa ") : p))
    const text = join(edited)
    expect(text.length).toBeGreaterThanOrEqual(0.95 * (2 << 20))

    let wrong = 0
    let correct = 0
    const t0 = performance.now()
    anchored.forEach((i, k) => {
      const pos = resolveAnchor(text, anchors[k])
      const want = offsetOf(edited, i)
      if (pos && pos.start === want && pos.end === want + edited[i].length) correct++
      else if (pos) wrong++
    })
    const ms = performance.now() - t0
    expect(ms).toBeLessThan(5000)
    expect(wrong).toBe(0)
    expect(correct).toBeGreaterThanOrEqual(495)
  }, 30_000)
})


describe("anchor: câu lặp và ô giống nhau trong mục hoặc bảng", () => {
  const INTRO = "Phần mở đầu của tài liệu, không liên quan đến các mục bên dưới.\n\n"
  const OUTRO = "\n\nHết tài liệu."
  const body = "Nhóm phụ trách ghi nhận đầy đủ hồ sơ nộp đúng hạn cho phòng hành chính."
  const names = ["Mục A", "Mục B", "Mục C"]
  // Mỗi mục là "## tên", dòng trống, rồi nội dung; mục cách nhau bằng dòng trống.
  const build = (intro: string, bodies: string[], outro: string) =>
    intro + bodies.map((b, j) => `## ${names[j]}\n\n${b}`).join("\n\n") + outro
  const bodyStart = (intro: string, bodies: string[], i: number) =>
    intro.length + bodies.slice(0, i).reduce((n, b, j) => n + `## ${names[j]}\n\n`.length + b.length + 2, 0) + `## ${names[i]}\n\n`.length
  const edit = (b: string) => b.replace("đúng hạn", "trước hạn")

  for (const k of [2, 3]) {
    for (const intro of ["", INTRO]) {
      it(`câu lặp ở ${k} mục, có chữ sau mục cuối, sửa một mục thì trỏ đúng mục đó (chèn đầu file: ${intro ? "có" : "không"})`, () => {
        const orig = Array.from({ length: k }, () => body)
        const text0 = build("", orig, OUTRO)
        for (let i = 0; i < k; i++) {
          const s = bodyStart("", orig, i)
          const a = createAnchor(text0, s, s + body.length)!
          const edited = orig.map((b, j) => (j === i ? edit(b) : b))
          const want = bodyStart(intro, edited, i)
          expect(resolveAnchor(build(intro, edited, OUTRO), a), `mục ${i + 1}/${k}`).toEqual({ start: want, end: want + edited[i].length })
        }
      })
    }
  }

  // Mục cuối là phần cuối file: anchor không có suffix. Chưa xử lý được nên test này đỏ.
  for (const k of [2, 3]) {
    for (const intro of ["", INTRO]) {
      it(`câu lặp ở ${k} mục, mục cuối là phần cuối file, sửa mục cuối thì trỏ đúng mục đó (chèn đầu file: ${intro ? "có" : "không"})`, () => {
        const orig = Array.from({ length: k }, () => body)
        const s = bodyStart("", orig, k - 1)
        const a = createAnchor(build("", orig, ""), s, s + body.length)!
        const edited = orig.map((b, j) => (j === k - 1 ? edit(b) : b))
        const want = bodyStart(intro, edited, k - 1)
        expect(resolveAnchor(build(intro, edited, ""), a)).toEqual({ start: want, end: want + edited[k - 1].length })
      })
    }
  }

  const rows = ["Viết báo cáo", "Gửi hồ sơ", "Nộp bản in"]
  const table = (row2: string) => "Việc | Trạng thái\n" + rows.map((r, j) => `${r} | ${j === 1 ? row2 : "Xong"}`).join("\n") + "\n\nHết bảng."
  for (const intro of ["", INTRO]) {
    it(`ô "Xong" thành "Đang làm" khi dòng khác cũng "Xong" thì không trỏ sang dòng khác (chèn đầu file: ${intro ? "có" : "không"})`, () => {
      const text0 = table("Xong")
      const s = text0.indexOf("Gửi hồ sơ | Xong") + "Gửi hồ sơ | ".length
      const a = createAnchor(text0, s, s + "Xong".length)!
      expect(resolveAnchor(intro + table("Đang làm"), a)).toBeNull()
    })
  }

  it("xoá một bản trong bốn bản sao giống hệt cùng ngữ cảnh: còn ba bản nên orphan, không đoán", () => {
    const W = "Điều khoản thanh toán chung áp dụng cho mọi hợp đồng của công ty: "
    const P = "Khoản thanh toán trong 30 ngày kể từ ngày nhận hoá đơn."
    const unit = W + P
    const original = unit.repeat(4) + W
    const s = unit.length * 3 + W.length
    const a = createAnchor(original, s, s + P.length)!
    expect(resolveAnchor(unit.repeat(3) + W, a)).toBeNull()
  })
})

describe("mục lặp (B46)", () => {
  // Hai khối giống hệt nhau, chỉ khác dòng tên môi trường. Anchor đặt ở "Khởi động lại dịch vụ." của production.
  const block = (env: string) => [env, "Chạy lệnh cài đặt.", "Khởi động lại dịch vụ.", "Kiểm tra nhật ký."].join("\n") + "\n"
  const STAGING = block("Môi trường staging")
  const PROD = block("Môi trường production")
  const TARGET = "Khởi động lại dịch vụ."
  const text0 = STAGING + PROD
  const prodStart = STAGING.length
  const a = createAnchor(text0, prodStart + PROD.indexOf(TARGET), prodStart + PROD.indexOf(TARGET) + TARGET.length)!

  // Kết quả phải là null hoặc đúng câu cũ nằm trong khối production, không được rơi vào staging.
  const expectInProd = (text: string, r: { start: number; end: number } | null) => {
    if (r === null) return
    expect(r.start).toBeGreaterThanOrEqual(prodStart)
    expect(text.slice(r.start, r.end)).toBe(TARGET)
  }

  it("sửa dòng ngay trước thì vẫn trỏ production hoặc báo mất vị trí", () => {
    const edited = STAGING + PROD.replace("Chạy lệnh cài đặt.", "Chạy lệnh nâng cấp.")
    expectInProd(edited, resolveAnchor(edited, a))
  })

  it("chèn dòng ngay sau dòng 'Kiểm tra nhật ký.' thì vẫn trỏ production hoặc báo mất vị trí", () => {
    const edited = STAGING + PROD.replace("Kiểm tra nhật ký.\n", "Kiểm tra nhật ký.\nBáo cho nhóm.\n")
    expectInProd(edited, resolveAnchor(edited, a))
  })

  it("chèn dòng ngay sau chính câu được anchor thì vẫn trỏ production hoặc báo mất vị trí", () => {
    const edited = STAGING + PROD.replace(TARGET + "\n", TARGET + "\nBáo cho nhóm.\n")
    expectInProd(edited, resolveAnchor(edited, a))
  })

  it("xoá chính câu được anchor thì báo mất vị trí, không nhảy sang staging", () => {
    const edited = STAGING + PROD.replace(TARGET + "\n", "")
    expectInProd(edited, resolveAnchor(edited, a))
    expect(resolveAnchor(edited, a)).toBeNull()
  })

  it("đoạn văn xuôi dài được chuyển xuống cuối tài liệu bốn đoạn thì comment đi theo", () => {
    const moved = "Đoạn giới thiệu về kế hoạch thu hồi công nợ quý ba năm nay."
    const paras = ["Mở đầu về bối cảnh của dự án.", moved, "Nhóm đã họp và thống nhất hướng xử lý.", "Kết luận tạm thời cho ban điều hành."]
    const src = paras.join("\n\n")
    const s = src.indexOf(moved)
    const anchor = createAnchor(src, s, s + moved.length)!
    const next = [paras[0], paras[2], paras[3], moved].join("\n\n")
    const at = next.indexOf(moved)
    expect(resolveAnchor(next, anchor)).toEqual({ start: at, end: at + moved.length })
  })

  it("văn xuôi có đoạn mới chèn ở đầu tài liệu thì anchor dịch đúng vị trí", () => {
    const paras = ["Mở đầu về bối cảnh của dự án.", "Đoạn cần góp ý nằm ở giữa tài liệu này.", "Nhóm đã họp và thống nhất hướng xử lý.", "Kết luận tạm thời cho ban điều hành."]
    const src = paras.join("\n\n")
    const s = src.indexOf(paras[1])
    const anchor = createAnchor(src, s, s + paras[1].length)!
    const NEW = "Đoạn mới chèn ở đầu tài liệu.\n\n"
    expect(resolveAnchor(NEW + src, anchor)).toEqual({ start: s + NEW.length, end: s + NEW.length + paras[1].length })
  })
})

describe("chèn mục cùng mẫu phía trên (B58)", () => {
  // Mục cùng mẫu: cùng nhãn và cùng số dòng, khác nội dung. Mục mới chèn ngay phía trên mục cũ.
  const doc = (ls: string[]) => ls.join("\n") + "\n"
  // Kết quả phải là null, hoặc đúng vị trí của chính câu cũ trong văn bản mới. Không bao giờ rơi vào khối mới chèn.
  const expectOldOrNull = (oldText: string, newText: string, exact: string, strict = false) => {
    const s = oldText.indexOf(exact)
    const a = createAnchor(oldText, s, s + exact.length)!
    const r = resolveAnchor(newText, a)
    const want = { start: newText.indexOf(exact), end: newText.indexOf(exact) + exact.length }
    if (strict) expect(r).toEqual(want)
    else if (r !== null) expect({ start: r.start, end: r.end, text: newText.slice(r.start, r.end) }).toEqual({ ...want, text: exact })
  }

  const INTRO = "Báo cáo tuần tổng hợp tiến độ của nhóm phát triển, gồm việc đã xong và kế hoạch tuần tới cho từng người."
  const week = (title: string, owner: string, done: string, next: string) => [title, `Người phụ trách: ${owner}`, "Đã xong", done, "Tuần tới", next]
  const W12 = week("Tuần 12 (16/03)", "Nguyễn An", "Sửa lỗi đăng nhập trên điện thoại", "Viết tài liệu hướng dẫn")
  const W11 = week("Tuần 11 (09/03)", "Lê Bình", "Tối ưu tốc độ trang chủ", "Chuẩn bị bản demo")
  const W13 = week("Tuần 13 (23/03)", "Phạm Hoa", "Thiết kế lại màn hình danh sách", "Kiểm thử hồi quy")
  const weekOld = doc([INTRO, ...W12, ...W11])
  const weekNew = doc([INTRO, ...W13, ...W12, ...W11])

  it("báo cáo tuần: chèn Tuần 13 phía trên Tuần 12 thì anchor 'Tuần 12 (16/03)' không nhảy sang khối mới", () => {
    expectOldOrNull(weekOld, weekNew, "Tuần 12 (16/03)")
  })

  const meet = (date: string, attendees: string, decision: string, task: string) => [`Họp ngày ${date}`, `Có mặt: ${attendees}`, "Quyết định", decision, "Việc cần làm", task]
  const meetOld = doc([...meet("10/12/2026", "An, Bình, Lan", "Chốt ngân sách quý sau", "Lan gửi biên bản"), ...meet("03/12/2026", "An, Bình", "Hoãn lịch ra mắt", "Bình cập nhật lịch")])
  const meetNew = doc([...meet("17/12/2026", "An, Lan", "Duyệt danh sách khách mời", "An gửi thư mời"), ...meet("10/12/2026", "An, Bình, Lan", "Chốt ngân sách quý sau", "Lan gửi biên bản"), ...meet("03/12/2026", "An, Bình", "Hoãn lịch ra mắt", "Bình cập nhật lịch")])

  it("biên bản họp: chèn 'Họp ngày 17/12/2026' phía trên thì anchor 'Họp ngày 10/12/2026' không trỏ vào mục mới", () => {
    expectOldOrNull(meetOld, meetNew, "Họp ngày 10/12/2026")
  })

  const row = (cells: string[]) => cells.join(" | ")
  const head = row(["Trang", "Trạng thái", "Người làm"])
  const tableOld = doc([head, row(["Trang đăng nhập", "Đang làm", "Nguyễn An"]), row(["Trang chủ", "Xong", "Lê Bình"])])
  const tableNew = doc([head, row(["Trang đăng ký", "Đang làm", "Nguyễn An"]), row(["Trang đăng nhập", "Đang làm", "Nguyễn An"]), row(["Trang chủ", "Xong", "Lê Bình"])])

  it("bảng dạng chữ: chèn dòng 'Trang đăng ký' phía trên thì anchor 'Trang đăng nhập' không trỏ vào dòng mới", () => {
    expectOldOrNull(tableOld, tableNew, "Trang đăng nhập")
  })

  it("cùng mẫu báo cáo tuần: anchor vào câu nội dung duy nhất 'Sửa lỗi đăng nhập trên điện thoại' phải khớp đúng, không null", () => {
    expectOldOrNull(weekOld, weekNew, "Sửa lỗi đăng nhập trên điện thoại", true)
  })
})
