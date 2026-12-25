# Sửa trực quan và đề xuất sửa: spec và kế hoạch

- **Trạng thái:** đã duyệt hướng làm. Bước 1 (thử nghiệm) xong, trừ gõ tiếng Việt trên máy thật. Bước 2 (backend) xong. Bước 3 (sửa Markdown) xong phần code, còn chờ gõ thử tiếng Việt trên máy thật. Bước 5 xong phần sửa HTML tại chỗ, chưa có đề xuất trên HTML.
- **Ngày:** 2026-12-25
- Bổ sung cho [SPEC.md](../SPEC.md) và [ARCHITECTURE.md](ARCHITECTURE.md). Mục 11 liệt kê chỗ phải sửa trong hai file đó khi duyệt.

## 1. Mục tiêu

- **Editor** (admin project, hoặc người được chia sẻ quyền chỉnh sửa) bấm vào chữ trong tài liệu và sửa ngay trên trang đọc, như trong Word, rồi lưu thành version mới.
- **Người bình luận** bôi đen một đoạn, gõ nội dung muốn thay và gửi dưới dạng comment. Admin project bấm **Chấp nhận** là tài liệu được sửa, không phải gõ lại.

**Hai nguyên tắc**

1. Lưu là tạo version mới. Version cũ không bao giờ bị ghi đè.
2. Chỗ không sửa thì giữ nguyên từng ký tự trong file gốc.

### Quyết định đã chốt

| # | Quyết định |
|---|---|
| E1 | Chỉ editor sửa trực tiếp. Người bình luận đề xuất qua comment, admin project chấp nhận hoặc từ chối |
| E2 | Sửa trực quan kiểu Word |
| E3 | Sửa được cả Markdown và HTML |

"Editor" là admin của project (vai `owner` của tài liệu) hoặc người được chia sẻ quyền chỉnh sửa. Vai trò theo tài liệu: `viewer < commenter < editor < owner`; xem SPEC.md §3.

### Không làm

- Nhiều người cùng gõ một lúc, con trỏ realtime.
- Tự gộp hai bản sửa trùng nhau.
- Tự động lưu thành version. Chỉ bản nháp được lưu tự động.
- Phông, cỡ chữ, màu, căn lề trong Markdown: định dạng Markdown không lưu được những thứ này.
- Kéo thả bố cục, sửa CSS hay biểu đồ của file HTML bằng giao diện trực quan.

## 2. Sửa được những gì

| | Markdown | HTML |
|---|---|---|
| Sửa chữ, đậm, nghiêng, link | Có | Có |
| Thêm, xoá đoạn văn | Có | P1 |
| Tiêu đề, danh sách, checklist, trích dẫn, code block, đường kẻ | Có | Chỉ sửa chữ bên trong |
| Bảng | Sửa ô, thêm và xoá hàng, cột | Chỉ sửa chữ trong ô |
| Bố cục, màu sắc, CSS, script | Không có trong Markdown | Qua "Sửa mã nguồn" |
| Nội dung do JavaScript tạo ra | Không có | Qua "Sửa mã nguồn" |

HTML bị giới hạn hơn vì mỗi file có cấu trúc riêng. Trình sửa chỉ thay chữ tại chỗ để không làm hỏng giao diện của file.

**"Sửa mã nguồn"** là lối dự phòng trong menu phụ, dùng cho cả hai loại file, là một ô văn bản đơn giản.

## 3. Yêu cầu

### Admin sửa trực tiếp

| ID | Ưu tiên | Yêu cầu |
|---|---|---|
| EDIT-1 | P0 | Editor sửa ngay trên trang đọc, không có nút Sửa: vào tài liệu là ở chế độ "Chỉnh sửa" (menu Chế độ chuyển sang "Xem"). Version cũ và người dưới editor chỉ có Xem |
| EDIT-2 | P0 | Sửa trực quan với các khả năng ở mục 2. Thanh công cụ, Ctrl/Cmd + B, I, K, Z, S |
| EDIT-3 | P0 | Khối không sửa giữ nguyên từng ký tự. Phần trình sửa không hiểu (HTML thô, frontmatter, footnote) hiện thành khối khoá, không bị mất |
| EDIT-4 | P0 | "Xem trước" hiển thị giống hệt trang đọc sau khi lưu |
| EDIT-5 | P0 | "Lưu" tạo version mới. Nội dung không đổi thì không tạo |
| EDIT-6 | P0 | Có người vừa lưu version khác thì báo xung đột, không lặng lẽ lưu chồng |
| EDIT-7 | P0 | Bản nháp tự lưu trên trình duyệt. Tải lại trang, hết phiên hay lưu lỗi đều không mất chữ |
| EDIT-8 | P0 | Giới hạn như upload: 2 MB, không rỗng, không quá phức tạp. Lỗi hiện tại chỗ, nội dung còn nguyên |
| EDIT-9 | P0 | "Sửa mã nguồn" cho cả hai loại file |
| EDIT-10 | P0 | Dán từ Word hoặc web chỉ giữ định dạng ở mục 2. Với HTML thì dán thành chữ thường |
| EDIT-11 | P1 | Báo trước số thread đang mở sẽ mất vị trí nếu lưu |
| EDIT-12 | P1 | Hiện ảnh cục bộ ngay trong trình sửa (P0 hiện khung kèm tên ảnh; xem trước vẫn có ảnh thật). Chèn ảnh mới |
| EDIT-13 | P1 | "Dùng lại version này" ở version cũ |
| EDIT-14 | P1 | Danh sách version hiện người lưu và thời điểm |

### Đề xuất sửa

| ID | Ưu tiên | Yêu cầu |
|---|---|---|
| SUG-1 | P0 | Bôi đen một đoạn thì có thêm nút "Đề xuất sửa" cạnh "Comment". Mọi thành viên đều dùng được |
| SUG-2 | P0 | Đề xuất gồm nội dung thay thế (điền sẵn đoạn gốc) và lời giải thích không bắt buộc. Để trống nội dung thay thế nghĩa là xoá đoạn đó |
| SUG-3 | P0 | Đề xuất là một thread: có trả lời, @mention và link riêng. Thẻ thread hiện bản cũ gạch ngang và bản mới, kèm nhãn "Cũ", "Mới" để không chỉ dựa vào màu |
| SUG-4 | P0 | Admin bấm "Chấp nhận": tài liệu có version mới với đoạn đã thay, thread được resolve, ghi "Đã chấp nhận" |
| SUG-5 | P0 | Admin bấm "Từ chối": thread được resolve, ghi "Đã từ chối", tài liệu không đổi. Muốn nêu lý do thì trả lời trước |
| SUG-6 | P0 | Không tìm được chính xác đoạn cần thay thì **không tự sửa**: mở trình sửa với đề xuất bên cạnh để admin làm tay |
| SUG-7 | P0 | Đề xuất chỉ là chữ thường, tối đa 2.000 ký tự, nằm trong một khối (một đoạn văn, một mục, một ô bảng) |
| SUG-8 | P0 | Đề xuất mới báo cho mọi admin của project, không chỉ người đã upload |
| SUG-9 | P1 | Báo cho người đề xuất khi bị từ chối. Khi được chấp nhận thì thông báo version mới đã tới họ |
| SUG-10 | P1 | Chấp nhận nhiều đề xuất rồi lưu một lần trong trình sửa |

Comment thường vẫn như cũ. Member không muốn viết sẵn câu thay thế thì cứ comment, admin tự sửa.

## 4. Màn hình

**Trang đọc có hai chế độ**, cùng một URL `/p/[projectId]/d/[docId]` (đường `/edit` cũ chuyển về đây, giữ query):

- **Chỉnh sửa** (editor, desktop, version mới nhất): thanh trên có menu **Chế độ** ("Chỉnh sửa" / "Xem"), nút Lưu, "Thêm tuỳ chọn" (Xem trước bản chưa lưu, Sửa mã nguồn, Bỏ thay đổi chưa lưu), Chia sẻ. Người có quyền thấp hơn không thấy menu Chế độ.
- **Xem**: iframe tài liệu như trước, kể cả script của file HTML.
- Dưới 1024px, version cũ, file mà trình sửa không giữ nguyên được: mở ở Xem kèm lý do. HTML có `<script` vẫn mở ở Chỉnh sửa; dải thông báo script có nút "Chuyển sang Xem" để chạy script.
- **Lưu tại chỗ:** Lưu xong thì trang không dựng lại. Con trỏ, undo và chữ đang gõ giữ nguyên; trang đọc chỉ đổi "version đang xem" sang version vừa lưu, và lần lưu sau dùng version đó làm `base`. Đổi chế độ không mất chữ chưa lưu: bản nháp vẫn nằm trên trang và thông báo "Bạn có thay đổi chưa lưu. Đây là bản đã lưu." kèm "Tiếp tục sửa".
- **Điện thoại (< 1024px):** chỉ có Xem. "Chia sẻ" và đăng nhập nằm ở hàng một của thanh trên, chỉ hiện biểu tượng; nút cao tối thiểu 44px.

**Sơ đồ trình sửa cũ** (nay là chế độ Chỉnh sửa; thanh công cụ và thread như dưới)

```text
+--------------------------------------------------------------------------+
| < Tên tài liệu     Đã lưu nháp lúc 14:02       [Xem trước] [Huỷ] [Lưu]   |
| Đoạn văn v | B  I  S | Danh sách | Link | Bảng | Code              [...] |
+-------------------------------------------------+------------------------+
|   Kế hoạch phát hành 2.4                        | Thread đang mở         |
|   Trang đọc phải hiện nội dung trong 2 giây...  | Minh đề xuất sửa: ...  |
+-------------------------------------------------+------------------------+
```

- Kiểu chữ và độ rộng cột giống trang đọc.
- Menu `[...]` ("Thêm tuỳ chọn") có "Sửa mã nguồn". Dưới 1024px thì thread nằm trong bottom sheet như trang đọc.
- **Rời trang khi có chữ chưa lưu:** nháp ghi được thì giữ và đi tiếp; không ghi được thì hỏi.
- **Có nháp cũ:** mở lại thì dùng nháp, kèm nút "Bỏ nháp, lấy bản mới nhất".
- Sửa H1 không đổi tiêu đề tài liệu, giống upload version mới hiện nay.

**Thẻ đề xuất**

```text
| Nguyễn Hoàng Minh · đề xuất sửa   |
| Cũ:  trong 2 giây ở mạng 4G       |   (gạch ngang)
| Mới: trong 2 giây (p75, mạng 4G)  |
| "Ghi rõ để QA biết cách đo"       |
| [Từ chối] [Chấp nhận]             |   (chỉ admin thấy)
```

**Xung đột** (đang sửa từ version 4, An vừa lưu version 5):

| Lựa chọn | Kết quả |
|---|---|
| Xem version 5 | Mở tab mới, nháp giữ nguyên |
| Vẫn lưu bản của tôi | Tạo version 6. Bản của An còn ở version 5 nhưng **không** có trong version 6; hộp thoại nói rõ điều này |
| Tiếp tục sửa | Đóng hộp thoại |

Chấp nhận đề xuất mà gặp xung đột thì tự tải version mới nhất và tìm lại đoạn một lần. Vẫn xung đột thì báo lỗi.

## 5. Sửa Markdown mà không làm hỏng file

Trình sửa trực quan thông thường đọc cả file rồi ghi lại cả file, nên có thể đổi những chỗ người dùng không đụng tới. Marko làm theo từng khối:

1. Tách file thành các khối cấp ngoài cùng (đoạn văn, danh sách, bảng, code...), mỗi khối nhớ nguyên văn của nó.
2. Hiển thị thành trình soạn thảo trực quan.
3. Khi lưu, khối không đổi thì ghi lại nguyên văn, khối đã đổi mới được sinh lại Markdown.

- **Đơn vị là một khối.** Sửa một ô thì cả bảng được viết lại, có thể đổi khoảng trắng căn cột; sửa một mục thì cả danh sách được viết lại. Nội dung không đổi.
- **HTML thô, frontmatter, định nghĩa link và footnote** là khối khoá. Footnote hoặc HTML nằm giữa câu là phần tử khoá trong câu: di chuyển và xoá được, không sửa được chữ bên trong.
- **Tự kiểm tra:** ngay khi mở, ghép lại mọi khối phải ra đúng file gốc. Sai thì mở chế độ mã nguồn.
- **Thư viện đề xuất:** Tiptap 3 (MIT) với `@tiptap/markdown`, dùng `marked` để tách khối. Chỉ tải ở trang sửa.

**Quy tắc rút ra từ bước 1** (số đo ở mục 12):

- Khối nào tự ghi lại mà kết quả hiển thị khác đi thì khoá, kiểm tra bằng `marked` ngay lúc mở.
- Khoá định nghĩa footnote (`[^1]: ...`), vì `marked` không hiểu cú pháp này.
- Quy tắc gõ tắt của thư viện biến `1 * 2 * 3` thành chữ nghiêng. Chỉ nhận `*chữ*` khi sát dấu sao không có dấu cách.
- Thư viện không escape cú pháp ở **đầu dòng** (`# `, `- `, `1. `, `---`, `|`, thụt 4 dấu cách). Marko phải tự làm, nếu không câu bắt đầu bằng "1. " sẽ biến thành danh sách.
- Khi đánh dấu đậm hoặc nghiêng, đẩy dấu câu và khoảng trắng ở hai mép ra ngoài. `**(chữ),**sau` không phải chữ đậm trong Markdown.
- Địa chỉ ảnh cũng phải lọc như link. Thư viện để nguyên `javascript:` trong `src` (không chạy được, nhưng không nên có).

**An toàn:** trình sửa Markdown chạy trong trang của app, không trong iframe. Nội dung chỉ đi qua các loại khối đã khai báo, không bao giờ chèn HTML của file vào trang. HTML thô hiện dạng chữ. Link chỉ nhận `http`, `https`, `mailto`, `#` và đường dẫn tương đối.

## 6. Sửa HTML

File HTML có CSS và script riêng nên phải sửa trong iframe cách ly:

1. Server tạo bản dùng để sửa: gắn vào mỗi khối chữ vị trí của nó trong file gốc. Script của file **không chạy** ở bản này.
2. Người dùng bấm vào khối chữ và sửa tại chỗ.
3. Iframe gửi nội dung khối đã sửa ra trang cha. Trang cha lọc còn chữ, đậm, nghiêng, link, code, xuống dòng, rồi thay đúng đoạn đó trong file gốc.

- Phần còn lại của file, gồm CSS và script, giữ nguyên từng ký tự.
- Vị trí lấy từ tokenizer của `x/net/html`. Riêng `<pre>` phải bỏ qua dấu xuống dòng ngay sau thẻ mở, vì trình duyệt không hiển thị nó.
- Chỉ sửa được khối chứa chữ và định dạng đơn giản. Khối có thuộc tính hay thẻ lạ bên trong thì khoá, để bước lọc không làm mất chúng.
- Phần chỉ hiện khi script chạy (biểu đồ, tab) sẽ trống hoặc bị ẩn khi sửa. Trình sửa ghi rõ điều này và chỉ sang "Sửa mã nguồn". Bấm vào chữ của khối bị khoá cũng có thông báo như vậy.
- `sandbox` giữ nguyên. CSP của bản sửa chỉ cho script của Marko chạy, chặt hơn trang đọc HTML.
- Message từ iframe vẫn là dữ liệu không tin cậy: kiểm tra ID khối (chỉ nhận ID trong `regions` server đã trả) và độ dài, lọc lại, và không bao giờ tự lưu.
- **Ctrl+S trong iframe không lưu.** Nó chỉ đưa focus tới nút "Lưu" và nhắc "Bấm Enter để lưu version mới."; bấm Ctrl+S lần nữa ở trang cha mới lưu. Khác trình sửa Markdown (Ctrl+S lưu ngay), vì không message nào từ iframe được dẫn tới ghi dữ liệu.
- Dán luôn thành chữ thường. Enter là xuống dòng (`<br>`; trong `<pre>` là `\n`), không tách đoạn. Thêm hoặc xoá đoạn là việc của P1.
- Đậm và nghiêng bị tắt ở chữ đã đậm hoặc nghiêng sẵn (tiêu đề, `th`). Khoảng trắng cuối khối mà trình duyệt làm mất không tính là sửa.

**Comment khi đang sửa.** Comment gắn với version **đã lưu**. Khi bôi đen một đoạn trong bản đang sửa, trang cha tính lại vị trí trên chữ render của version đã lưu (`editor/lib/anchors.ts`: `rebase` chỉ nhận khi khớp nguyên văn sau khi gộp khoảng trắng). Đoạn vừa gõ mà chưa lưu thì báo "Không tìm thấy đoạn này trong version đã lưu. Hãy lưu rồi comment, hoặc chuyển sang Xem." Thread cũ vẫn tô nền và bấm được trong trình sửa (Markdown: decoration của ProseMirror, ánh xạ qua từng bước gõ, hoãn khi đang gõ bộ gõ tiếng Việt; HTML: viewer ở chế độ sửa vẫn gửi `marko:selection`, `marko:thread-click`, `marko:comment-shortcut`; link không mở). Chỉ người có quyền bình luận mới có panel thread.

## 7. Chấp nhận đề xuất

1. Trình duyệt của admin tải nội dung version mới nhất, dựng mô hình như trình sửa.
2. Tìm đoạn gốc bằng `resolveAnchor` đang dùng cho comment, trên chữ của mô hình đó, sau khi **bỏ mọi khoảng trắng** ở cả hai bên. Chữ của khối khoá vẫn nằm trong chuỗi để đoạn ở khối khoá không bị gán sang bản giống hệt ở chỗ khác. Chỉ tự áp dụng khi chữ tìm được **giống hệt** đoạn gốc và nằm trong một khối sửa được. Còn lại theo SUG-6.
3. Thay chữ, giữ định dạng tại điểm đầu của đoạn. Nội dung của member luôn được escape, nên không chèn được thẻ hay script vào file.
4. Gửi lên server. Tạo version và đánh dấu thread nằm **trong cùng một transaction**.

Phải bỏ khoảng trắng vì trang đọc và mô hình sửa khác nhau ở khoảng trắng giữa các khối. Không bỏ thì khoảng 8% đề xuất không tìm được chỗ (không tính file gần như toàn khối khoá); bỏ thì còn 0,1%.

Server không kiểm chứng được version mới có đúng bằng đề xuất hay không. Điều này chấp nhận được vì chỉ admin gọi được, mà admin vốn sửa được mọi thứ.

## 8. API và dữ liệu

| Endpoint | Quyền | Mô tả |
|---|---|---|
| `GET /api/versions/{id}/download` | Viewer | Đã có. Nguồn nội dung cho trình sửa |
| `POST /api/documents/{id}/versions?base=<versionId>` | Editor | Đã có, thêm `base` tuỳ chọn |
| `POST /api/documents/{id}/preview?mode=view\|edit` | Editor | Mới. Multipart, field `file`. 201 `{id, warnings}`. `edit` chỉ cho HTML |
| `GET /api/previews/{id}/render` | Người tạo, còn là editor | Mới. HTML cho iframe |
| `POST /api/documents/{id}/threads` | Commenter | Đã có, thêm `suggestion: string \| null` |
| `POST /api/threads/{id}/accept?base=<versionId>` | Admin | Mới. Multipart, field `file`. 201 `{version, warnings}` |
| `POST /api/threads/{id}/reject` | Admin | Mới. 200 `Thread` |

```sql
alter table threads
  add column suggestion text check (char_length(suggestion) <= 2000),
  add column decision text check (decision in ('accepted', 'rejected')),
  add check (suggestion is null or anchor is not null),
  add check (decision is null or suggestion is not null);
```

`Thread` thêm `suggestion` và `decision`. Người quyết định và thời điểm dùng lại `resolved_by`, `resolved_at`.

**Tham số `base`**, kiểm tra sau khi khoá dòng `documents`:

1. Nội dung giống version mới nhất: trả version đó với 200, không tạo mới, không thông báo. Nhờ vậy gửi lại sau lỗi mạng không tạo version trùng.
2. `base` không phải version mới nhất: 409 `VERSION_CONFLICT`.
3. Còn lại: tạo version. Không có `base` (upload file) thì hành vi giữ nguyên.

**Quy tắc của đề xuất**

- Chấp nhận hoặc từ chối đề xuất đã có `decision`: 409 `CONFLICT`. Riêng gửi lại `accept` hoặc `reject` đã thành công thì trả 200.
- Mở lại thread bị từ chối thì xoá `decision`, admin quyết định lại được. Thread đã chấp nhận thì giữ nguyên `decision`.
- Resolve thường không áp dụng đề xuất. Người đề xuất rút lại bằng cách xoá comment; thread còn trả lời thì ở lại như thread thường.
- Lời giải thích trống thì `body` là `""`; email và hộp thông báo dùng nội dung đề xuất làm đoạn trích.
- `accept` nằm ở feature comment và gọi service của document, vì comment đã phụ thuộc document; chiều ngược lại sẽ tạo vòng import. Khoá project vẫn là khoá đầu tiên.

**Xem trước**

- `POST` dùng lại `prepare` (cùng kiểm tra, hàng đợi, ngân sách render với upload). Giới hạn 120 lần/giờ mỗi người, tách khỏi 60 lần upload/giờ.
- Giữ trong bộ nhớ: mỗi người một bản, hết hạn sau 10 phút, tổng tối đa 128 MB. Mất bản này thì `GET` trả 404 và client tự tạo lại một lần, không đụng tới nội dung đang sửa.
- Cùng CSP và header bảo mật như `/versions/{id}/render`, với `Cache-Control: no-store`.
- Không dùng `srcdoc` hay `blob:` vì chúng thừa hưởng CSP của app nên `viewer.js` không chạy.

**Thông báo version:** nếu người nhận còn một thông báo version chưa đọc của tài liệu đó thì chuyển nó sang version mới thay vì thêm dòng, giữ `email_done_at`. Sửa nhiều lần liên tiếp chỉ tạo một thông báo và tối đa một email. Áp dụng cho cả upload file.

**Bản nháp:** localStorage khoá `marko:edit:<userId>:<docId>`, gồm nội dung và `baseVersionId`, ghi sau 1 giây ngừng gõ. Hết dung lượng thì hiện "Chưa lưu được nháp" và cảnh báo khi đóng tab.

## 9. Rủi ro

| Rủi ro | Cách xử lý |
|---|---|
| Khối đã sửa sinh ra Markdown khác ý | Đã đo: 0,2% số khối, chủ yếu là URL thành link. Xem trước dùng bộ render thật của server |
| Bộ gõ tiếng Việt (Unikey, Telex, bàn phím điện thoại) lỗi trong trình sửa | Giả lập đạt cả hai kiểu gõ. **Còn phải thử tay** trên Windows, Android và iPhone |
| Tài liệu dài làm trình sửa chậm | Đã đo tới 1,9 MB trên máy tính, dùng được. Chưa đo trên điện thoại thật |
| Đề xuất áp dụng sai chỗ | Chỉ tự áp dụng khi khớp tuyệt đối, ngoài ra admin làm tay |
| Nháp chứa cả tài liệu còn trên trình duyệt sau khi đăng xuất | Chấp nhận, giống nháp comment (B30) |
| Chữ vừa gõ chưa lưu thì chưa comment được (comment gắn với version đã lưu) | Báo rõ và đề nghị lưu trước. Google Docs không có giới hạn này |
| Markdown có nhiều HTML thô: khối mã bị khoá thay cho bản render | Chuyển sang Xem |
| Mỗi lần mở Chỉnh sửa tốn một lần render; HTML tốn thêm một lần tạo bản sửa qua hàng upload | Bận thì tự về Xem |
| Bị hạ quyền hoặc tài liệu bị xoá khi đang sửa | Giữ trình sửa, hạ về chỉ đọc; nháp còn trên trình duyệt |
| Mở nháp từ version cũ rồi comment: thread gắn vào version cũ đó | Backend có thể từ chối; thử lại sau khi lưu |
| Dưới 1024px chỉ có Xem | Chưa kiểm trên điện thoại thật |
| Xoá ai khỏi project không gỡ quyền mời đích danh của họ ở từng tài liệu; người chia sẻ dò được email nào có tài khoản (tối đa 100/ngày) | Chấp nhận, giống Google |

## 10. Các bước làm

| Bước | Nội dung | Xong khi |
|---|---|---|
| 1. Thử nghiệm (xong, trừ gõ tay) | Sửa Markdown theo khối, gắn vị trí cho HTML, tìm đoạn đề xuất, bộ gõ, tốc độ. Không có giao diện hoàn chỉnh | Có số đo cho từng mục và quyết định giữ hay đổi thư viện |
| 2. Backend (xong) | `base`, xem trước, đề xuất, chấp nhận, từ chối, thông báo | Test API đạt với bốn vai: chưa đăng nhập, người ngoài, member, admin |
| 3. Sửa Markdown (xong, trừ gõ tay) | Trình sửa, nháp, lưu, xung đột, xem trước, mã nguồn | Phát hành được cho Markdown |
| 4. Đề xuất sửa | Gửi, hiển thị, chấp nhận và từ chối với Markdown | Member đề xuất, admin bấm một nút là có version mới |
| 5. Sửa HTML (xong sửa tại chỗ, trừ gõ tay; chưa có đề xuất) | Sửa trong iframe, đề xuất với HTML | Mọi mục nghiệm thu đạt |
| 6. P1 | Các mục P1 | Từng mục có test |

Đề xuất trên HTML vẫn do admin làm tay. Bước 1 làm trước vì nếu cách tách khối không ổn thì cả thiết kế phải đổi.

**Nghiệm thu P0**

- [x] Mở rồi lưu mà không sửa: không có version mới.
- [x] Sửa một chữ trong một đoạn: file tải về chỉ khác ở đoạn đó. Thử với frontmatter, HTML thô, footnote, bảng, tiếng Việt và HTML có script.
- [ ] Gõ tiếng Việt đúng dấu trên Windows, Android và iPhone.
- [ ] Member đề xuất, admin chấp nhận: có version mới, thread ghi "Đã chấp nhận", đậm và nghiêng xung quanh còn nguyên.
- [ ] Đoạn gốc đã bị sửa trước khi chấp nhận: tài liệu không tự đổi, trình sửa mở ra.
- [ ] Member gọi thẳng API lưu, xem trước, chấp nhận, từ chối: 403. Người ngoài: 404.
- [ ] Đề xuất chứa `<script>`, `<img onerror>` hoặc cú pháp Markdown: hiện thành chữ trong tài liệu.
- [x] Bộ file tấn công không chạy được code trong trình sửa Markdown, bản sửa HTML và bản xem trước.
- [ ] Hai admin cùng lưu hoặc cùng chấp nhận một đề xuất: chỉ một request thành công.
- [x] Gửi lại sau lỗi mạng: chỉ có một version. (Markdown)
- [x] Tắt tab giữa chừng hoặc hết phiên: nháp còn nguyên. (Markdown)
- [ ] Lưu 5 lần liên tiếp: người đã góp ý có một thông báo version chưa đọc và tối đa một email.
- [ ] Trình sửa và đề xuất dùng được bằng bàn phím và ở 375px. (Trình sửa đạt ở 375px, phím tắt có test)

## 11. Tài liệu phải sửa khi duyệt

SPEC.md và ARCHITECTURE.md đã sửa phần backend ở bước 2. Route `/edit` và trang quyền riêng tư đã sửa ở bước 3. Message mới của viewer và bản sửa HTML đã ghi ở ARCHITECTURE.md (bước 5).

- **SPEC.md:** bỏ "Sửa nội dung ngay trên web" và "Suggest edit" khỏi mục Ngoài phạm vi; định nghĩa Version; bảng quyền; thêm yêu cầu EDIT và SUG, route, API, bảng `threads`, giới hạn tần suất, trường hợp biên.
- **ARCHITECTURE.md:** endpoint, kiểu `Thread`, mã `VERSION_CONFLICT`, bản sửa HTML và message mới, quy tắc thông báo. Sửa cùng thay đổi code.
- **Trang quyền riêng tư:** phần lưu trữ trên trình duyệt phải nhắc tới nháp tài liệu.

## 12. Kết quả bước 1 (2026-12-25)

Kết luận: **giữ thiết kế và giữ Tiptap 3.35** (dùng `marked` 17.0.6). Đo trên 539 file Markdown có sẵn (17.208 khối khác nhau, phần lớn là README của thư viện) và 35 file HTML. Kết quả hiển thị so bằng goldmark, bộ render thật của Marko.

| Thử | Kết quả |
|---|---|
| Mở rồi lưu 12 tài liệu, không sửa | 12/12 giữ nguyên từng ký tự |
| Ghi lại một khối, hiển thị như cũ | 97,6%. Tự khoá bắt được phần lớn số còn lại, lọt 47 khối (0,3%): URL thành link, ID tiêu đề có `&` `<` `>`, footnote |
| Chèn một từ vào khối bất kỳ | 16.767/16.805 đúng (99,8%) |
| Gõ 32 mẫu ký tự đặc biệt ở 6 vị trí | Sau khi vá: mọi mẫu đều ra chữ thường, trừ URL trần tự thành link như dự kiến. `<script>` và `onerror` ra chữ thường |
| Đậm, nghiêng trên vùng tròn từ | 1.570/1.570 đúng |
| Đậm, nghiêng khi mép vùng chọn là dấu câu hoặc khoảng trắng | Sai 7,6%, xử lý bằng quy tắc đẩy dấu câu ở mục 5. Đo lại ở bước 3 trên vùng chọn có mép bất kỳ: sai 4/4.466 mỗi loại đậm, nghiêng, gạch ngang |
| Tìm lại đoạn đề xuất, cùng version | 10.856 lần: 0 sai chỗ, 9 không tìm được, 951 nằm trong khối khoá nên admin làm tay |
| Gắn vị trí vào HTML | 35/35 file giữ nguyên DOM, 2.325 vùng ánh xạ không sai, 93% chữ sửa được |
| File Markdown tấn công | Không có script chạy, không có request ra ngoài |
| Gõ tiếng Việt giả lập (kiểu composition và kiểu Unikey) | Đúng ở đoạn văn, chữ đậm, ô bảng và iframe HTML |
| Dung lượng tải thêm | 162 KB gzip, chỉ ở trang sửa |

| Tài liệu | Mở | Mỗi phím (p95) |
|---|---|---|
| 200 KB | 0,2 giây | 19 ms |
| 1 MB | 0,6 giây | 27 ms |
| 1,9 MB | 1,2 giây | 49 ms |
| 200 KB, CPU giả lập chậm 4 lần | 1,5 giây | 64 ms |

**Giới hạn cần biết**

- File có nhiều HTML thô bị khoá nhiều. Một README có tới 82% chữ nằm trong khối khoá, phần đó phải sửa qua mã nguồn. Tài liệu của chính Marko thì gần như không khoá gì.
- 35 file HTML chủ yếu là tài liệu của Go. Chưa có nhiều file do AI tạo với bố cục phức tạp, nên con số 93% có thể thấp hơn ngoài thực tế.
- Chưa đo việc tìm lại đề xuất khi tài liệu đã có version mới; phần này dựa vào thuật toán anchor đang có và điều kiện khớp tuyệt đối.
- Chỉ thử trên Chromium. Chưa thử Firefox và Safari.
