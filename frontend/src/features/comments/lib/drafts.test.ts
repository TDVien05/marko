import { describe, expect, it, vi } from "vitest"
import { activeMentionIds, clearDraft, loadDraft, newDraft, saveDraft } from "./drafts"

describe("drafts", () => {
  it("lưu, đọc, xoá bản nháp theo user/doc/slot", () => {
    const d = newDraft({ text: "xin chào", sentSig: "sig" }) // đã gửi: giữ ID để gửi lại không trùng
    saveDraft("u1", "d1", "new", d)
    expect(loadDraft("u1", "d1", "new")?.ids).toEqual(d.ids)
    expect(loadDraft("u2", "d1", "new")).toBeNull()
    clearDraft("u1", "d1", "new")
    expect(loadDraft("u1", "d1", "new")).toBeNull()
  })
  it("chỉ giữ mention còn trong nội dung, tên có dấu cách", () => {
    const ms = [{ id: "a", name: "Nguyễn Văn An" }, { id: "b", name: "Bình" }]
    expect(activeMentionIds("chào @Nguyễn Văn An nhé", ms)).toEqual(["a"])
    expect(activeMentionIds("chào Bình", ms)).toEqual([])
  })
})

describe("drafts: dữ liệu hỏng và giới hạn", () => {
  it("JSON hỏng hoặc sai hình dạng trong localStorage thì trả null, không ném lỗi", () => {
    const k = "marko:draft:u9:d9:new"
    for (const raw of ["{", "null", "42", '"chuỗi"', '{"text":1,"mentions":[],"ids":{"thread":"a","comment":"b"}}', '{"text":"x","mentions":"no","ids":{"thread":"a","comment":"b"}}', '{"text":"x","mentions":[],"ids":{"thread":"a"}}', "[]"]) {
      localStorage.setItem(k, raw)
      expect(() => loadDraft("u9", "d9", "new")).not.toThrow()
      expect(loadDraft("u9", "d9", "new")).toBeNull()
    }
    localStorage.removeItem(k)
  })
  it("lỗi ghi localStorage (hết dung lượng) không làm hỏng luồng", () => {
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("quota", "QuotaExceededError") })
    try {
      expect(() => saveDraft("u1", "d1", "new", newDraft({ text: "x" }))).not.toThrow()
    } finally {
      spy.mockRestore()
    }
  })
  it("khoá bản nháp tách theo slot: thread và bản nháp mới không ghi đè nhau", () => {
    saveDraft("u3", "d3", "new", newDraft({ text: "mới" }))
    saveDraft("u3", "d3", "thread-1", newDraft({ text: "trả lời" }))
    expect(loadDraft("u3", "d3", "new")?.text).toBe("mới")
    expect(loadDraft("u3", "d3", "thread-1")?.text).toBe("trả lời")
    clearDraft("u3", "d3", "new")
    clearDraft("u3", "d3", "thread-1")
  })
  it("mention trùng id chỉ xuất hiện một lần", () => {
    const ms = [{ id: "a", name: "An" }, { id: "a", name: "An" }]
    expect(activeMentionIds("@An và @An", ms)).toEqual(["a"])
  })
  it("mention đã xoá khỏi nội dung thì không gửi", () => {
    expect(activeMentionIds("không còn ai", [{ id: "a", name: "An" }])).toEqual([])
  })
  // Bug: includes("@An") khớp cả "@Anh". Người được mention không có trong nội dung vẫn nhận thông báo.
  it("tên là tiền tố của tên khác không được coi là mention", () => {
    expect(activeMentionIds("chào @Anh nhé", [{ id: "a", name: "An" }])).toEqual([])
  })
})

describe("drafts: slot sửa comment", () => {
  it("slot edit:<id> tách khỏi new và thread; xoá edit không đụng hai slot kia", () => {
    saveDraft("u4", "d4", "new", newDraft({ text: "mới" }))
    saveDraft("u4", "d4", "thread-1", newDraft({ text: "trả lời" }))
    saveDraft("u4", "d4", "edit:c1", newDraft({ text: "đang sửa" }))
    expect(loadDraft("u4", "d4", "edit:c1")?.text).toBe("đang sửa")
    clearDraft("u4", "d4", "edit:c1")
    expect(loadDraft("u4", "d4", "edit:c1")).toBeNull()
    expect(loadDraft("u4", "d4", "new")?.text).toBe("mới")
    expect(loadDraft("u4", "d4", "thread-1")?.text).toBe("trả lời")
    clearDraft("u4", "d4", "new")
    clearDraft("u4", "d4", "thread-1")
  })
})

describe("drafts: ID theo lần đọc", () => {
  it("bản chưa gửi: đọc hai lần ra hai cặp ID khác nhau, còn text, mention, anchor giữ nguyên", () => {
    const anchor = { exact: "đoạn", prefix: "Mở đầu ", suffix: " cuối", start: 7, end: 11 }
    saveDraft("u5", "d5", "new", newDraft({ text: "góp ý @An", mentions: [{ id: "a", name: "An" }], anchor }))
    const first = loadDraft("u5", "d5", "new")!
    const second = loadDraft("u5", "d5", "new")!
    expect(first.ids.thread).not.toBe(second.ids.thread)
    expect(first.ids.comment).not.toBe(second.ids.comment)
    for (const d of [first, second]) {
      expect(d.text).toBe("góp ý @An")
      expect(d.mentions).toEqual([{ id: "a", name: "An" }])
      expect(d.anchor).toEqual(anchor)
    }
    clearDraft("u5", "d5", "new")
  })
  it("bản đã gửi (có sentSig): đọc lại giữ nguyên ID để gửi lại không tạo trùng", () => {
    const saved = newDraft({ text: "đã gửi", sentSig: "sig" })
    saveDraft("u6", "d6", "new", saved)
    expect(loadDraft("u6", "d6", "new")!.ids).toEqual(saved.ids)
    expect(loadDraft("u6", "d6", "new")!.ids).toEqual(saved.ids)
    clearDraft("u6", "d6", "new")
  })
})
