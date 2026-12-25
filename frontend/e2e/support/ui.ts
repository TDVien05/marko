import { expect, type Frame, type Locator, type Page } from "@playwright/test"

/**
 * Bôi đen toàn bộ nội dung một phần tử bằng chuột thật: kéo từ đầu tới cuối phần tử.
 * Dùng được cho phần tử trong iframe vì boundingBox trả về toạ độ của trang cha.
 */
export async function selectWholeElement(page: Page, el: Locator) {
  await el.scrollIntoViewIfNeeded()
  const box = await el.boundingBox()
  if (!box) throw new Error("Phần tử chưa có hộp hiển thị để bôi đen")
  await page.mouse.move(box.x + 1, box.y + 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 1, box.y + box.height - 2, { steps: 10 })
  await page.mouse.up()
}

/** Text của mọi highlight thread đang vẽ trong iframe (CSS Custom Highlight API). */
export function readHighlightTexts(frame: Frame): Promise<string[]> {
  return frame.evaluate(() => {
    const registry = (CSS as unknown as { highlights: Map<string, Iterable<Range>> }).highlights
    const out: string[] = []
    for (const name of ["marko-thread", "marko-active"]) {
      const h = registry.get(name)
      if (h) for (const r of h) out.push(r.toString())
    }
    return out
  })
}

/** Không có thanh cuộn ngang trên trang ở chiều rộng hiện tại. */
export async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow, "trang cuộn ngang").toBeLessThanOrEqual(0)
}

/** Thread có chứa một đoạn text (ví dụ nội dung comment đã gửi). */
export const threadWith = (page: Page, text: string) => page.locator("article", { hasText: text })

/** Mở reader và đợi iframe báo ready: đoạn văn cần thấy đã hiển thị trong iframe. */
export async function waitReaderReady(page: Page, visibleText: string): Promise<Frame> {
  // Admin mở thẳng chế độ Chỉnh sửa: chuyển sang Xem trước khi đợi iframe đọc.
  const mode = page.getByRole("button", { name: "Chế độ: Chỉnh sửa" })
  await expect(page.locator("#doc-frame").or(mode)).toBeVisible()
  if (await mode.isVisible()) {
    await mode.click()
    await page.getByRole("menuitemradio", { name: "Xem" }).click()
  }
  const frameEl = page.locator("#doc-frame")
  await expect(frameEl).toBeVisible()
  const handle = await frameEl.elementHandle()
  const frame = await handle!.contentFrame()
  if (!frame) throw new Error("Không lấy được iframe tài liệu")
  await expect(frame.getByText(visibleText, { exact: false }).first()).toBeVisible({ timeout: 20_000 })
  return frame
}
