import { afterEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { addImages, uploadDocument } from "./api"
import { MAX_BYTES, imageKey, isImage, validateFile, validateImage, warningText } from "./upload"
import { UploadZone } from "./components/UploadZone"

vi.mock("./api", () => ({
  uploadDocument: vi.fn(),
  addImages: vi.fn(),
  getWarnings: vi.fn(),
  useInvalidateDocs: () => () => {},
}))

// React cần cờ này để act() không cảnh báo trong jsdom.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const file = (name: string, size = 4) => new File([new Uint8Array(size)], name)

describe("nhận diện file", () => {
  it("ảnh được nhận theo đuôi, không phân biệt hoa thường; .md không phải ảnh", () => {
    expect(isImage(file("A.JPEG"))).toBe(true)
    expect(isImage(file("logo.webp"))).toBe(true)
    expect(isImage(file("ghi.md"))).toBe(false)
    expect(isImage(file("anh.png.md"))).toBe(false)
  })

  it("validateImage và validateFile báo đúng lỗi", () => {
    expect(validateImage(file("a.png", 0))).toBe("File rỗng")
    expect(validateImage(file("a.png", MAX_BYTES + 1))).toBe("Ảnh lớn hơn 2 MB")
    expect(validateImage(file("a.svg"))).toBe("Chỉ nhận ảnh .png, .jpg, .jpeg, .gif, .webp")
    expect(validateImage(file("a.png"))).toBeNull()
    expect(validateFile(file("a.md", MAX_BYTES + 1))).toBe("File lớn hơn 2 MB")
    expect(validateFile(file("a.png"))).toBe("Chỉ nhận file .md, .markdown, .html, .htm")
    expect(validateFile(file("a.html"))).toBeNull()
  })
})

describe("khoá tên ảnh", () => {
  it("NFD và NFC, chữ hoa và chữ thường cho cùng một khoá", () => {
    const nfc = "Sơ đồ.PNG".normalize("NFC")
    const nfd = "Sơ đồ.PNG".normalize("NFD")
    expect(nfd).not.toBe(nfc)
    expect(imageKey(nfd)).toBe(imageKey(nfc))
    expect(imageKey(nfd)).toBe("sơ đồ.png")
  })
})

describe("warningText", () => {
  it("liệt kê tối đa 5 tên rồi ghi số ảnh còn lại", () => {
    const names = ["a.png", "b.png", "c.png", "d.png", "e.png", "f.png", "g.png"]
    expect(warningText({ code: "RELATIVE_IMAGES", count: 7, names })).toBe(
      "7 ảnh chưa có: a.png, b.png, c.png, d.png, e.png và 2 ảnh khác",
    )
  })

  it("đúng 5 tên thì không ghi 'và ... khác'; không có tên thì không có dấu hai chấm", () => {
    expect(warningText({ code: "RELATIVE_IMAGES", count: 5, names: ["a.png", "b.png", "c.png", "d.png", "e.png"] })).toBe(
      "5 ảnh chưa có: a.png, b.png, c.png, d.png, e.png",
    )
    expect(warningText({ code: "RELATIVE_IMAGES", count: 3 })).toBe("3 ảnh chưa có")
  })

  it("DUPLICATE_IMAGES nói cách sửa", () => {
    expect(warningText({ code: "DUPLICATE_IMAGES", count: 1, names: ["a.png"] })).toBe(
      "1 ảnh trùng tên ở nhiều thư mục: a.png. Hãy đổi tên một ảnh rồi upload lại tài liệu",
    )
  })
})

describe("UploadZone tách ảnh và tài liệu", () => {
  let root: Root | null = null
  let host: HTMLDivElement | null = null

  afterEach(() => {
    act(() => root?.unmount())
    host?.remove()
    root = null
    host = null
    vi.clearAllMocks()
  })

  function render() {
    host = document.createElement("div")
    document.body.appendChild(host)
    root = createRoot(host)
    act(() => root!.render(createElement(UploadZone, { projectId: "p1", compact: false })))
    return host
  }

  // Gửi file như khi chọn bằng ô file (cùng đường đi với kéo thả).
  async function pick(files: File[]) {
    const input = host!.querySelector<HTMLInputElement>('input[type="file"]')!
    Object.defineProperty(input, "files", { value: files, configurable: true })
    // Mock trả về ngay, nên vài vòng chờ macrotask là đủ để start() chạy hết.
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }))
      for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
    })
  }

  it("ảnh được gửi cho đúng tài liệu cần, ảnh thừa báo tên", async () => {
    vi.mocked(uploadDocument).mockResolvedValue({
      document: { id: "d1" } as never,
      version: { id: "v1" } as never,
      warnings: [{ code: "RELATIVE_IMAGES", count: 1, names: ["A.png"] }],
    } as never)
    vi.mocked(addImages).mockResolvedValue({ warnings: [], errors: [] })
    render()

    const md = file("ghi.md")
    const png = file("a.png")
    const unused = file("thua.png")
    await pick([md, png, unused])

    expect(uploadDocument).toHaveBeenCalledTimes(1)
    expect(vi.mocked(uploadDocument).mock.calls[0][1]).toBe(md)
    expect(addImages).toHaveBeenCalledTimes(1)
    expect(vi.mocked(addImages).mock.calls[0][0]).toBe("d1")
    expect(vi.mocked(addImages).mock.calls[0][1]).toEqual([png])
    expect(host!.textContent).toContain("Ảnh không khớp tài liệu nào: thua.png.")
  })

  it("chỉ thả ảnh thì không upload gì và hướng dẫn kéo kèm tài liệu", async () => {
    render()
    await pick([file("a.png")])
    expect(uploadDocument).not.toHaveBeenCalled()
    expect(addImages).not.toHaveBeenCalled()
    expect(host!.textContent).toContain("Kéo kèm file .md hoặc .html, hoặc chọn Thêm ảnh ở menu của tài liệu.")
  })

  it("nhiều hơn 10 tài liệu thì chỉ nhận 10 và báo số đã bỏ", async () => {
    vi.mocked(uploadDocument).mockResolvedValue({ document: { id: "d" } as never, version: {} as never, warnings: [] } as never)
    render()
    const docs = Array.from({ length: 11 }, (_, i) => file(`t${i}.md`))
    await pick(docs)
    expect(uploadDocument).toHaveBeenCalledTimes(10)
    expect(host!.textContent).toContain("Chỉ nhận tối đa 10 file mỗi lần. Đã bỏ 1 file.")
  })
})
