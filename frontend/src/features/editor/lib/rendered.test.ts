import { describe, expect, it } from "vitest"
import { imageKey, parseRendered } from "./rendered"

describe("imageKey", () => {
  it("lấy tên file cuối, chữ thường, bỏ query và giải mã", () => {
    expect(imageKey("./Img/Anh%20Mot.PNG?x=1#y")).toBe("anh mot.png")
    expect(imageKey("a\\b\\C.png")).toBe("c.png")
  })
})

describe("parseRendered", () => {
  it("đọc chữ và chỉ nhận ảnh nhúng dạng data", () => {
    const r = parseRendered("v1", '<h1>Chào</h1><p>Một <b>đoạn</b></p><img data-marko-img="a.png" src="data:image/png;base64,AAA"><img data-marko-img="b.png" src="https://x/y.png">')
    expect(r.versionId).toBe("v1")
    expect(r.text).toContain("Một đoạn")
    expect(Object.keys(r.images)).toEqual(["a.png"])
  })
})
