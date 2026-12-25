# Marko: Product & Technical Spec

- **Trạng thái:** Đã duyệt, đang triển khai. Hợp đồng kỹ thuật chi tiết: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **Ngày:** 2026-12-24
- **Tên "Marko":** tên tạm, lấy theo thư mục project

## 1. Tổng quan

Marko là web app để một nhóm đọc và góp ý trên tài liệu Markdown/HTML. Admin tạo project, mời thành viên bằng email và upload file. Hệ thống hiển thị file thành trang đọc đẹp. Thành viên bôi đen đoạn văn bản để comment, trả lời và resolve như Google Docs.

**Vấn đề:** file `.md`/`.html` (thường do dev hoặc AI tạo ra) khó đọc với người không có công cụ phù hợp. Góp ý qua chat thì mất liên kết với đoạn văn đang bàn.

**Luồng cốt lõi:** tạo project → upload file → mời người → người được mời đọc và comment đúng đoạn → admin sửa, upload phiên bản mới → comment cũ vẫn bám đúng chỗ.

### Ngoài phạm vi MVP

- Nhiều người cùng gõ một lúc, con trỏ realtime của nhiều người.
- Thư mục lồng nhau, tìm kiếm toàn văn, tích hợp GitHub/Slack.
- Thanh toán, gói cước, workspace/tổ chức.

## 2. Thuật ngữ

| Thuật ngữ | Nghĩa |
|---|---|
| Project | Không gian chứa tài liệu và thành viên |
| Document | Một tài liệu trong project, có một hoặc nhiều version |
| Version | Nội dung của một lần upload hoặc một lần lưu trên web, không bao giờ bị sửa |
| Thread | Một cuộc thảo luận, gắn với một đoạn văn bản hoặc với cả tài liệu |
| Comment | Một tin nhắn trong thread. Comment đầu tiên mở thread |
| Anchor | Dữ liệu xác định đoạn văn bản mà thread gắn vào |
| Orphan | Thread không còn tìm được đoạn gốc trong version đang xem |

## 3. Vai trò và quyền

Vai trò tính theo từng project. Người tạo project tự động là admin. Một người có thể là admin ở project này và member ở project khác.

| Hành động | Admin | Member | Người ngoài |
|---|:-:|:-:|:-:|
| Xem project, tài liệu, version cũ | Có | Có | Không |
| Tải file gốc | Có | Có | Không |
| Tạo thread, trả lời, @mention | Có | Có | Không |
| Resolve / mở lại thread | Có | Có | Không |
| Sửa comment | Của mình | Của mình | Không |
| Xoá comment | Tất cả | Của mình | Không |
| Đề xuất sửa | Có | Có | Không |
| Chấp nhận, từ chối đề xuất | Có | Không | Không |
| Upload, sửa, đổi tên, xoá tài liệu | Có | Không | Không |
| Mời, gửi lại, thu hồi lời mời | Có | Không | Không |
| Đổi vai trò, xoá thành viên | Có | Không | Không |
| Đổi tên, xoá project | Có | Không | Không |
| Rời project | Có* | Có | Không |

\* Project luôn phải có ít nhất một admin. Admin cuối cùng không thể rời, tự hạ quyền hay bị xoá.

### Quyền theo tài liệu

Ngoài project, từng tài liệu có thể được chia sẻ riêng (DOC-11, DOC-12). Trên một tài liệu có bốn vai trò, xếp từ thấp lên cao: **viewer < commenter < editor < owner**. Vai trò thực của một người là vai trò **lớn nhất** trong ba nguồn:

| Nguồn | Cho vai trò |
|---|---|
| Project | admin: `owner`; member: `commenter` |
| Mời đích danh (email trùng email tài khoản) | `viewer`, `commenter` hoặc `editor` |
| Đường liên kết (`link_role`) | như đã đặt; người **chưa đăng nhập** chỉ được tối đa `viewer` |

| Hành động | viewer | commenter | editor | owner |
|---|:-:|:-:|:-:|:-:|
| Xem và tải **bản mới nhất** | Có | Có | Có | Có |
| Xem và tải version cũ, xem thread | Không | Có | Có | Có |
| Tạo thread, trả lời, resolve, @mention, sửa và xoá comment của mình | Không | Có | Có | Có |
| Xoá comment của người khác | Không | Không | Không | Có |
| Đổi tên, upload version, ảnh, sửa trên web, chấp nhận hoặc từ chối đề xuất | Không | Không | Có | Có |
| Xoá tài liệu | Không | Không | Không | Có |
| Chia sẻ (mời đích danh, đặt quyền đường liên kết) | Không | Không | Chỉ khi được mời đích danh | Có |

Người xem (viewer) không thấy ai đã upload hay sửa và không thấy số thread. Editor nhờ đường liên kết không chia sẻ được. Editor được mời đích danh chia sẻ được, kể cả đổi hoặc gỡ quyền của chính mình. Gỡ ai khỏi project **không** gỡ quyền mời đích danh của họ ở từng tài liệu.

Các thao tác ở project (danh sách tài liệu, upload tài liệu mới, mời thành viên, cài đặt) vẫn chỉ theo bảng trên.

**Nguyên tắc bắt buộc:**

- Server kiểm tra quyền ở mọi request. Ẩn nút trên giao diện không được tính là kiểm tra quyền.
- Người đã đăng nhập mà không có vai trò nào trên tài nguyên nhận `404`, không phải `403`, để không lộ việc tài nguyên có tồn tại.
- Người có vai trò nhưng thiếu quyền nhận `403`.
- Người **chưa đăng nhập** luôn nhận cùng một `401` khi mở tài liệu mà họ không xem được, dù tài liệu không tồn tại, bị hạn chế hay thiếu quyền: không lộ gì, và trang đọc dẫn tới đăng nhập. Ngoại lệ: ID sai định dạng vẫn là `404`. Chỉ ba endpoint đọc (chi tiết tài liệu, render, tải về) mở cho khách, và chỉ khi tài liệu có đường liên kết.
- Người bị xoá khỏi project hoặc bị gỡ quyền mời mất quyền ngay ở request kế tiếp, kể cả request `If-None-Match` đúng. Comment của họ được giữ lại.

## 4. Yêu cầu chức năng

Mức ưu tiên: **P0** cần cho MVP, **P1** làm ngay sau MVP, **P2** để sau.

### 4.1 Tài khoản

| ID | Ưu tiên | Yêu cầu |
|---|---|---|
| AUTH-1 | P0 | Đăng nhập bằng Google hoặc link gửi qua email. Không dùng mật khẩu |
| AUTH-2 | P0 | Link đăng nhập dùng một lần, hết hạn sau 15 phút |
| AUTH-3 | P0 | Email được chuẩn hoá (bỏ khoảng trắng, chữ thường) và là duy nhất. Hai cách đăng nhập cùng một email đã xác minh vào cùng một tài khoản |
| AUTH-4 | P0 | Lần đầu đăng nhập bằng email, người dùng phải nhập tên hiển thị |
| AUTH-5 | P0 | Đăng xuất. Session hết hạn sau 30 ngày không hoạt động |
| AUTH-6 | P1 | Tự xoá tài khoản ở trang Tài khoản: xoá dữ liệu cá nhân, comment còn lại hiện tác giả là "Người dùng đã xoá". Project mà mình là admin duy nhất và còn thành viên khác thì phải chuyển quyền trước; project chỉ có mình thì bị xoá theo, sau khi cảnh báo. Đã làm |
| AUTH-7 | P1 | Đổi tên hiển thị (1 đến 100 ký tự) ở trang Tài khoản. Chữ `@Tên cũ` trong comment đã gõ không đổi theo. Đã làm |

### 4.2 Project

| ID | Ưu tiên | Yêu cầu |
|---|---|---|
| PROJ-1 | P0 | Mọi người đã đăng nhập đều tạo được project (tên 1–100 ký tự, mô tả tuỳ chọn tối đa 500) |
| PROJ-2 | P0 | Trang chủ liệt kê các project mình tham gia, project có hoạt động gần nhất đứng trước |
| PROJ-3 | P0 | Admin đổi tên, sửa mô tả |
| PROJ-4 | P0 | Admin xoá project sau khi gõ lại đúng tên. Việc xoá là vĩnh viễn, gồm cả tài liệu và comment |

### 4.3 Mời thành viên

| ID | Ưu tiên | Yêu cầu |
|---|---|---|
| INV-1 | P0 | Admin nhập một hoặc nhiều email (tối đa 20 mỗi lần), chọn vai trò, mặc định là Member |
| INV-2 | P0 | Kết quả báo riêng từng email: đã gửi, sai định dạng, đã là thành viên, hoặc gửi lỗi |
| INV-3 | P0 | Lời mời hết hạn sau 7 ngày và chỉ dùng được một lần |
| INV-4 | P0 | Chỉ tài khoản có email **trùng** email được mời mới nhận được lời mời |
| INV-5 | P0 | Mở link chỉ hiện trang xác nhận. Người dùng chọn "Tham gia" hoặc "Từ chối"; phải bấm "Tham gia" thì mới vào project, vì bộ quét email có thể tự mở link |
| INV-6 | P0 | Admin xem lời mời đang chờ, đã từ chối hoặc hết hạn, gửi lại (link cũ mất hiệu lực, tính lại hạn) hoặc thu hồi |
| INV-7 | P0 | Mời lại email đang có lời mời chờ thì xử lý như gửi lại, không tạo bản ghi trùng |
| INV-8 | P1 | Người được mời thấy lời mời đang chờ (còn hạn) ngay trong app, ở trang danh sách project, và tham gia hoặc từ chối được mà không cần mở link trong email. Đã làm |

**Luồng nhận lời mời**

1. Người nhận bấm link trong email.
2. Chưa đăng nhập: chuyển sang đăng nhập với email điền sẵn, xong quay lại trang lời mời.
3. Đăng nhập đúng email: hiện tên project, người mời, nút "Tham gia" và nút "Từ chối". Từ chối thì admin thấy "Đã từ chối" và có thể gửi lại.
4. Đăng nhập sai email: báo "Lời mời này gửi tới a***@example.com" kèm nút đổi tài khoản, kể cả khi tài khoản đang dùng đã là thành viên của project.
5. Token hết hạn, bị thu hồi hoặc đã dùng: báo rõ và gợi ý liên hệ admin. Nếu người dùng đã là thành viên thì chuyển thẳng vào project.

### 4.4 Tài liệu

| ID | Ưu tiên | Yêu cầu |
|---|---|---|
| DOC-1 | P0 | Admin kéo thả hoặc chọn file `.md`, `.markdown`, `.html`, `.htm`. Tối đa 2 MB mỗi file, 10 file mỗi lần |
| DOC-2 | P0 | File phải là UTF-8 hợp lệ và không rỗng. File lỗi bị từ chối riêng, không ảnh hưởng file khác trong cùng lần upload |
| DOC-3 | P0 | Tiêu đề lấy theo thứ tự: `title` trong frontmatter (Markdown; khối giữa hai dòng `---` đầu file chỉ là frontmatter khi dòng đầu không trống và mọi dòng không thụt lề đều là `key:`, `- mục` hoặc `# ghi chú`, còn lại là nội dung và vẫn được hiện) hoặc `<title>` (HTML) → H1 đầu tiên → tên file. Admin đổi được |
| DOC-4 | P0 | Danh sách tài liệu hiện tiêu đề, loại file, số thread đang mở, người và thời điểm cập nhật |
| DOC-5 | P0 | Editor trở lên upload version mới cho tài liệu có sẵn. Phải cùng loại file (Markdown hoặc HTML). Trùng tên file **không** tự ghi đè, phải chọn rõ "Upload version mới" |
| DOC-6 | P0 | Commenter trở lên xem và tải được mọi version; viewer chỉ xem và tải bản mới nhất. Version cũ chỉ đọc, chỉ hiện các thread tạo trên chính version đó |
| DOC-7 | P0 | Owner (admin project) xoá tài liệu sau khi xác nhận. Xoá vĩnh viễn, gồm mọi version, comment và quyền đã mời |
| DOC-8 | P0 | Sau khi upload, hiện cảnh báo nếu file có ảnh còn thiếu (đếm số file khác nhau, kèm tên), hai ảnh cùng tên file ở khác thư mục, script hoặc CSS đường dẫn tương đối (không tải được), hoặc script trong Markdown bị loại bỏ |
| DOC-9 | P1 | Editor trở lên upload ảnh kèm tài liệu (PNG, JPEG, GIF, WebP, tối đa 2 MB mỗi ảnh, 7 MB và 50 ảnh mỗi tài liệu). Ảnh khớp với đường dẫn tương đối theo **tên file cuối**, không phân biệt hoa thường; thư mục bị bỏ qua. Ảnh gắn vào version mới nhất và version sau dùng lại được. Thay ảnh: upload ảnh trùng tên. File tải về không kèm ảnh. Đã làm |
| DOC-10 | P2 | So sánh khác biệt giữa hai version |
| DOC-11 | P0 | Chia sẻ đích danh: owner, hoặc editor được mời đích danh, nhập 1–20 email và chọn `viewer`, `commenter` hoặc `editor`. Email tới được cả khi chưa có tài khoản: quyền gắn với **email**, nên tạo tài khoản đúng email đó là vào được ngay. Kết quả báo riêng từng email: đã gửi, sai định dạng, đã có quyền từ project, hoặc gửi lỗi. Mời lại email đã có thì đổi vai trò và gửi lại email. Đổi vai trò, gỡ quyền được ở hộp "Chia sẻ"; trang chủ có mục "Được chia sẻ với tôi" cho tài liệu của project mà mình không là thành viên |
| DOC-12 | P0 | Đường liên kết chung: `restricted` (mặc định, mọi tài liệu sẵn có cũng vậy) hoặc ai có link đều mở được với vai trò `viewer`, `commenter` hoặc `editor`. Người **chưa đăng nhập** mở được tài liệu nhưng chỉ ở mức xem (bản mới nhất), không cần tài khoản; muốn bình luận hay sửa phải đăng nhập. Tắt link có hiệu lực ngay ở request kế tiếp |

### 4.5 Trang đọc

| ID | Ưu tiên | Yêu cầu |
|---|---|---|
| VIEW-1 | P0 | Markdown hỗ trợ CommonMark và GFM: bảng, checklist (chỉ đọc), gạch ngang, autolink, footnote |
| VIEW-2 | P0 | Code block có tô màu cú pháp và nút copy |
| VIEW-3 | P0 | Kiểu chữ dễ đọc: cột chữ khoảng 70 ký tự, dấu tiếng Việt hiển thị đúng, bảng rộng cuộn ngang trong khung riêng |
| VIEW-4 | P0 | Mục lục tự sinh từ H1–H3, đánh dấu mục đang đọc. Ẩn khi có dưới 2 heading |
| VIEW-5 | P0 | HTML giữ CSS của file. Nếu file không có CSS nào thì dùng theme của Markdown |
| VIEW-6 | P0 | Link ngoài mở tab mới. Link `#muc` cuộn trong tài liệu |
| VIEW-7 | P0 | Ảnh lỗi hoặc đường dẫn tương đối chưa có ảnh hiện khung thay thế kèm alt text |
| VIEW-8 | P1 | Dark mode cho giao diện và Markdown. HTML giữ màu gốc |
| VIEW-9 | P1 | Sơ đồ Mermaid và công thức toán KaTeX trong Markdown |

### 4.6 Comment

| ID | Ưu tiên | Yêu cầu |
|---|---|---|
| CMT-1 | P0 | Bôi đen văn bản hiện nút "Comment". Có phím tắt `Ctrl/Cmd + Alt + M` |
| CMT-2 | P0 | Comment được cho cả tài liệu, không cần chọn đoạn |
| CMT-3 | P0 | Đoạn có thread đang mở được tô nền. Bấm vào đoạn thì mở thread, bấm vào thread thì cuộn tới đoạn |
| CMT-4 | P0 | Panel xếp thread theo vị trí trong tài liệu. Thread cho cả tài liệu nằm đầu, orphan nằm nhóm riêng ở cuối |
| CMT-5 | P0 | Trả lời một cấp, xếp theo thời gian |
| CMT-6 | P0 | Resolve ẩn thread khỏi danh sách mở và bỏ tô nền. Có bộ lọc "Đang mở / Đã resolve". Mở lại được |
| CMT-7 | P0 | Trả lời vào thread đã resolve thì tự mở lại thread |
| CMT-8 | P0 | Sửa comment hiện nhãn "đã sửa". Xoá comment thì nội dung bị xoá thật, để lại dòng "Comment đã bị xoá" nếu thread còn comment khác. Thread không còn comment nào thì biến mất |
| CMT-9 | P0 | Nội dung là văn bản thuần 1–5.000 ký tự, giữ xuống dòng, URL tự thành link |
| CMT-10 | P0 | `@` gợi ý những người có vai trò từ commenter trở lên trên tài liệu: thành viên project và người được mời đích danh **đã có tài khoản**, tìm theo tên (không hiện email). Người chỉ có quyền xem hoặc chỉ có link không được nhắc |
| CMT-11 | P0 | Thay đổi của người khác hiện ra trong khoảng 10 giây khi đang mở tab, không cần tải lại |
| CMT-12 | P0 | Gửi lỗi thì giữ nguyên nội dung đang gõ và cho thử lại |
| CMT-13 | P0 | Mỗi thread có link riêng, mở link là tới đúng thread |
| CMT-14 | P1 | Emoji reaction |

### 4.7 Thông báo

| ID | Ưu tiên | Yêu cầu |
|---|---|---|
| NOTI-1 | P0 | Gửi email khi: được @mention, có trả lời trong thread mình từng tham gia, hoặc có thread mới trên tài liệu mình đã upload. Đề xuất sửa báo cho mọi admin của project. Chỉ người còn vai trò từ commenter trở lên trên tài liệu mới nhận; người ngoài project được mời đích danh cũng nhận |
| NOTI-2 | P0 | Không gửi cho chính người thực hiện. Mỗi người có tối đa một thông báo cho một comment, dù khớp nhiều điều kiện. Email gộp theo (người nhận, tài liệu): nhiều thông báo trong khoảng `NOTIFY_DELAY` thành một email, mỗi mục có link riêng |
| NOTI-3 | P0 | Email một mục gồm người viết, tên tài liệu, đoạn trích, nội dung và link tới thread. Email gộp có tiêu đề "N thông báo mới trong tài liệu" và liệt kê tối đa 20 mục |
| NOTI-4 | P0 | Mỗi người tắt được email của từng project. Email lời mời và đăng nhập không bị ảnh hưởng. Người ngoài project (được mời đích danh) chưa có nút tắt: email của họ không nêu tên project và có chân thư "Bạn nhận email này vì tài liệu được chia sẻ với bạn." |
| NOTI-5 | P1 | Hộp thông báo trong app (chuông): thông báo mention, trả lời, thread mới và version mới, đánh dấu đã đọc từng cái hoặc tất cả. Đã làm |
| NOTI-6 | P1 | Báo cho người đã comment trong tài liệu khi có version mới. Còn thông báo version chưa đọc của tài liệu đó thì cập nhật nó thay vì thêm. Đã làm |

### 4.8 Sửa và đề xuất sửa trên web

Yêu cầu EDIT-1 tới EDIT-14 và SUG-1 tới SUG-10 nằm ở [docs/EDITOR.md](docs/EDITOR.md). Backend đã có. Giao diện đã có phần sửa Markdown và sửa HTML tại chỗ (EDIT-1 tới EDIT-10, riêng HTML chưa thử gõ tiếng Việt trên máy thật); đề xuất sửa chưa làm.

## 5. Màn hình

| Route | Nội dung |
|---|---|
| `/login` | Google, form gửi link qua email |
| `/` | Chưa đăng nhập: trang giới thiệu. Đã đăng nhập: danh sách project, nút tạo project, mục "Được chia sẻ với tôi" (tài liệu được mời đích danh ở project mình không là thành viên) |
| `/privacy`, `/terms` | Chính sách quyền riêng tư, điều khoản. Xem được khi chưa đăng nhập |
| `/invite/[token]` | Xác nhận lời mời |
| `/account` | Đổi tên hiển thị, xoá tài khoản |
| `/p/[projectId]` | Danh sách tài liệu, vùng upload (admin) |
| `/p/[projectId]/members` | Thành viên, lời mời đang chờ. Member chỉ xem danh sách thành viên |
| `/p/[projectId]/settings` | Tên, mô tả, xoá project (admin); tắt email, rời project (mọi người) |
| `/p/[projectId]/d/[docId]` | Trang đọc, mở được khi chưa đăng nhập nếu tài liệu có đường liên kết. Editor sửa ngay tại đây (menu "Chế độ: Chỉnh sửa / Xem"). Tham số `?v=3` chọn version, `?thread=<id>` mở thread. Chưa đăng nhập mà không xem được thì chuyển tới đăng nhập |

**Trang đọc trên desktop (từ 1024px)**

```text
+--------------------------------------------------------------------+
| < Project / Tên tài liệu      [Version 3 v]  [Tải về]  [Comment 5] |
+--------------+-------------------------------------+---------------+
| Mục lục      |  # Tiêu đề                          | Đang mở | Xong|
| - Giới thiệu |                                     |               |
| - Kiến trúc  |  Đoạn văn có [phần được tô nền] ... | An: Chỗ này.. |
| - Triển khai |                                     |   Bình: Đồng ý|
|              |                                     | [Trả lời...]  |
+--------------+-------------------------------------+---------------+
```

**Dưới 1024px:** mục lục nằm trong menu, thread mở dạng bottom sheet. Nút "Comment" cố định cuối màn hình khi có vùng chọn, để không đè lên menu chọn chữ của hệ điều hành.

**Trạng thái phải có ở mỗi màn hình:** đang tải, trống (kèm hành động tiếp theo), lỗi (kèm nút thử lại), không có quyền hoặc không tồn tại.

## 6. Kiến trúc

### 6.1 Stack

| Phần | Lựa chọn |
|---|---|
| Backend | Go, `net/http`, pgx. Chia theo feature, mỗi feature có Controller, Service, Repository |
| Frontend | React, TypeScript, Vite, shadcn/ui, TanStack Query. Chia theo feature |
| Database | PostgreSQL. File lưu ở cột `text` vì tối đa 2 MB |
| Đăng nhập | Google OpenID Connect (`go-oidc`) và magic link, session lưu trong database |
| Email | SMTP, dùng được với mọi nhà cung cấp. Dev dùng Mailpit |
| Xử lý file | goldmark, chroma, bluemonday cho Markdown; `x/net/html` cho HTML |
| Cập nhật comment | Polling 10 giây khi tab đang hiển thị |

### 6.2 Pipeline hiển thị

```text
Markdown -> HTML -> sanitize, tô màu code, gắn id heading -+
                                                           +-> chèn viewer.js -> iframe sandbox
HTML ----> parse, bỏ base / meta refresh / meta CSP -------+
```

- Chỉ lưu file gốc. HTML được tạo khi có request, nên khi vá lỗi sanitizer thì mọi tài liệu cũ được vá theo.
- Ảnh cục bộ (bảng `document_images`) được nhúng **sau** sanitize: chỉ thẻ `<img>` có ảnh khớp bị viết lại, `src` thành `data:<loại ảnh trong database>;base64,...`, phần còn lại của trang giữ nguyên từng byte. Trong HTML thì `srcset` và `sizes` của ảnh được nhúng bị bỏ. Hai đường dẫn khác thư mục cùng tên file thì không nhúng ảnh nào (`DUPLICATE_IMAGES`). Tổng dữ liệu nhúng tối đa 10 MB mỗi trang, tính theo từng lần xuất hiện; quá thì giữ `src` gốc. Không hỗ trợ `<picture>`, ảnh nền CSS, SVG hay ảnh do script tạo.
- Response dùng `Cache-Control: private, no-cache` và ETag gồm ID version và phiên bản renderer, thêm hash các ảnh đang dùng nếu có (đổi ảnh thì ETag đổi). Quyền luôn được kiểm tra trước khi trả `304`.
- Mọi tài liệu được render trong **tiến trình con** của chính binary (`MARKO_RENDER_CHILD=1`), chỉ nhận hai biến môi trường `MARKO_RENDER_CHILD` và `GOMAXPROCS`, không có `DATABASE_URL` hay khoá API. Quá hạn thì bị giết, với bất kỳ mẫu file nào. Hạn là `2 giây + 6 µs mỗi byte` khi upload (2 MB là khoảng 14,6 giây), gấp đôi khi mở tài liệu đã nhận. Con dùng tối đa 1 GB RAM, trang ra quá 64 MB cũng bị từ chối. Quá hạn, quá bộ nhớ hay thẻ HTML lồng quá 512 cấp trả 400 `DOCUMENT_TOO_COMPLEX`; tài liệu đã nhận mà quá hạn thì 10 phút sau đó trả 400 ngay.
- Hàng đợi render nằm trong bộ nhớ: mỗi người một lượt, cả server một lượt cho upload và hai lượt cho mở tài liệu, chờ tối đa 20 giây (quá thì 429 nếu lượt trước của chính người đó chưa xong, 503 `BUSY` nếu hàng chung đầy). Mỗi người có ngân sách 2 phút render mỗi giờ. Tô màu code dừng sau 256 KB code cộng dồn trong một tài liệu.
- Khi upload, nội dung được chuẩn hoá Unicode về NFC và xuống dòng về `\n`. Tiếng Việt có hai cách mã hoá dấu, không chuẩn hoá thì việc tìm lại đoạn văn có thể sai. File tải về là bản đã chuẩn hoá.

### 6.3 Cách ly nội dung

File upload là nội dung **không tin cậy**, kể cả khi do admin đưa lên. Markdown và HTML dùng chung một loại iframe và một `viewer.js`, nhưng khác nhau về quyền chạy script (D1):

| | Markdown | HTML |
|---|---|---|
| Sanitize ở server | Có, theo danh sách cho phép | Không. Chỉ bỏ `base`, `meta refresh`, `meta CSP` |
| Script trong file | Không chạy | Được chạy, gồm cả thư viện từ CDN `https` |
| Lớp bảo vệ chính | Sanitize, CSP, sandbox | Sandbox, CSP |

1. **Iframe** có `sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"`. **Không bao giờ** thêm `allow-same-origin`, `allow-forms` hay `allow-top-navigation`. Script trong file chạy ở origin rỗng nên không đọc được cookie, storage hay DOM của app.
2. **CSP trên response của iframe** cũng có chỉ thị `sandbox`, nên mở thẳng URL vẫn bị cách ly. Dùng hash của `viewer.js` thay cho nonce, vì nonce không dùng được với cache `304`.

```text
Chung:     sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox;
           default-src 'none'; style-src 'unsafe-inline' https:; font-src https: data:;
           connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'
Markdown:  script-src 'sha256-<viewer.js>'; img-src https: data:
HTML:      script-src 'unsafe-inline' 'unsafe-eval' https: blob:; worker-src blob:;
           img-src https: data: blob:; media-src https: data: blob:
```

3. **CSP của app** có `frame-src 'self'`, để script trong file không chuyển iframe sang trang giả mạo ở nơi khác, và `frame-ancestors 'none'`.
4. **Trang cha giữ toàn bộ dữ liệu và lời gọi API.** Iframe không nhận token, session hay nội dung comment, chỉ nhận ID thread và anchor.
5. **Message từ iframe là không tin cậy**, vì script trong file HTML có thể giả mạo. Trang cha kiểm tra schema và giới hạn độ dài. Không message nào được tự gửi dữ liệu lên server: tạo comment luôn cần người dùng bấm nút trên giao diện của app.
6. **Script không gọi được mạng** (`fetch`, WebSocket). Biểu đồ phải có dữ liệu nằm sẵn trong file. `localStorage` được thay bằng bản lưu trong bộ nhớ để các file có nút đổi theme không bị lỗi.

Ảnh nhúng bằng `data:` nên CSP không đổi. Không có endpoint đọc ảnh riêng: ảnh chỉ ra ngoài qua `/render`, đã kiểm tra membership. Script của file HTML đọc được ảnh nhúng như đọc nội dung tài liệu.

**Rủi ro chấp nhận với file HTML:** script vẫn gửi được dữ liệu ra ngoài qua URL ảnh. Thứ nó đọc được chỉ có nội dung tài liệu, đoạn đang bôi đen và anchor (gồm đoạn trích đã được comment). Script cũng có thể vẽ giao diện giả bên trong khung tài liệu.

**Giao thức `postMessage`**

| Chiều | Message | Dữ liệu |
|---|---|---|
| iframe → cha | `ready` | Danh sách heading |
| iframe → cha | `selection` | Anchor và toạ độ vùng chọn, hoặc `null` |
| iframe → cha | `anchors-resolved` | Với mỗi thread: vị trí hoặc `orphan` |
| iframe → cha | `thread-click`, `active-heading`, `comment-shortcut` | ID tương ứng nếu có |
| cha → iframe | `set-anchors` | ID thread và anchor |
| cha → iframe | `focus-thread`, `scroll-to-heading` | ID |

Trang cha chỉ nhận message có `event.source` đúng là iframe đó và kiểm tra schema. Iframe chỉ nhận message từ `window.parent` với origin của app. Không dùng `event.origin` để nhận diện iframe, vì iframe sandbox có origin là `"null"`.

### 6.4 Anchor của comment

Đây là phần khó nhất của sản phẩm. Anchor lưu theo văn bản, không theo cấu trúc DOM, để vẫn dùng được khi HTML thay đổi.

```json
{
  "exact": "đoạn văn được chọn",
  "prefix": "tối đa 64 ký tự phía trước",
  "suffix": "tối đa 64 ký tự phía sau",
  "start": 1024,
  "end": 1042
}
```

- `start`/`end` là vị trí UTF-16 trong chuỗi ghép từ mọi text node của nội dung tài liệu, không tính phần Marko thêm vào như nút copy.
- Chuỗi này giữ nguyên khoảng trắng. Hàm tạo chuỗi phải là **một hàm duy nhất**, dùng cho cả tạo và tìm anchor.
- Vùng chọn dài 1–2.000 ký tự, được phép đi qua nhiều đoạn. Vùng chỉ có khoảng trắng bị bỏ qua.

**Thuật toán tìm lại đoạn văn**, chạy trong iframe mỗi khi mở tài liệu và mỗi khi script của file HTML làm thay đổi DOM:

1. Nếu văn bản tại `start..end` bằng `exact` và `prefix`, `suffix` đều khớp: dùng vị trí đó.
2. Tìm mọi vị trí của `exact`. Chấm điểm mỗi vị trí bằng số ký tự liên tiếp khớp với `prefix` (tính ngược từ cuối) cộng với `suffix` (tính từ đầu), cộng thêm 64 điểm nếu trọn `prefix` hoặc trọn `suffix` còn nguyên.
2a. Tìm các vùng nằm giữa 16 ký tự cuối của `prefix` và 16 ký tự đầu của `suffix` mà nội dung không còn là `exact` (kể cả vùng rỗng khi đoạn đã bị xoá) và còn nguyên ít nhất một phía ngữ cảnh: đoạn được góp ý có thể đã được sửa hoặc xoá ngay tại đó. Các vùng này cùng các bản nguyên văn ở bước 2 là đối thủ của nhau. Điểm cao nhất bị trùng thì orphan (trừ vùng nằm đúng vị trí cũ). Còn một đối thủ khác có ngữ cảnh còn nguyên mà gần `start` cũ hơn bên thắng thì cũng orphan, vì có thể đây là mục khác trong tài liệu có mục lặp. Bên thắng là vùng thì chỉ dùng khi giống `exact` từ 0,6 và không còn bản nguyên văn nào có một phía ngữ cảnh nguyên vẹn (nếu còn, vùng đó có thể là mục mới cùng mẫu chèn ngay phía trên), không thì orphan, không nhảy sang bản giống hệt ở chỗ khác; vùng rỗng (đã bị xoá) cho orphan, trừ khi còn đúng một bản nguyên văn và điểm ngữ cảnh của bản đó dưới 8: khi đó coi là đoạn được chuyển chỗ và đi theo nó.
3. Có đúng một vị trí thì dùng luôn, trừ khi `exact` ngắn hơn 32 ký tự: khi đó điểm ngữ cảnh phải đạt ít nhất `min(16, độ dài prefix + suffix)`, nếu không thì chuyển sang bước 4. Có nhiều đối thủ thì chọn điểm cao nhất, nếu điểm đó là duy nhất. Điểm cao nhất bị trùng, hoặc không phía nào còn nguyên mà hơn đối thủ thứ hai dưới 8 điểm: orphan.
4. **Tìm gần đúng** khi không có vị trí nguyên văn (kết quả vẫn là orphan nếu một vùng ở bước 2a gần vị trí cũ hơn mà không phải chính nó). Điểm đầu của đoạn là chỗ ngay sau mọi lần xuất hiện của 16 ký tự cuối của `prefix`, cộng (khi `exact` từ 32 ký tự) chỗ khớp 16 ký tự đầu của `exact`; điểm cuối đối xứng với `suffix` và 16 ký tự cuối của `exact`. Đoạn ở đầu hoặc cuối tài liệu (`prefix` hoặc `suffix` ngắn hơn 16) chỉ nhận khi khớp đúng đầu hoặc cuối văn bản. Mỗi cặp đầu và cuối cho một ứng viên, dài ít nhất 0,6 lần `exact`.
5. Ứng viên bị loại nếu giống phần **liền sau** `exact` (từ 8 ký tự trở lên) hơn giống chính `exact` (và đối xứng ở phía trước): đoạn đó đã bị xoá, thứ còn lại chỉ là dòng kế bên. Còn lại thì tính độ giống `1 - Levenshtein / độ dài lớn hơn` (theo ký tự với `exact` đến 200 ký tự, theo từ nếu dài hơn); cần ít nhất 0,6 khi cả hai biên có ngữ cảnh, 0,8 khi chỉ một biên.
6. Chọn ứng viên có điểm (độ giống cộng tỉ lệ khớp ngữ cảnh) cao nhất; nếu có ứng viên không chồng lấn kém dưới 0,15 thì orphan. Thà báo mất vị trí còn hơn gắn comment vào sai chỗ.

Orphan vẫn hiện trong panel với đoạn trích gốc, nhãn "Đoạn gốc đã thay đổi" và link tới version ban đầu. Vẫn trả lời và resolve được. Kết quả tìm **không** ghi vào database, nên anchor gốc luôn nguyên vẹn.

Tô nền bằng CSS Custom Highlight API để không sửa DOM của tài liệu. Trình duyệt không hỗ trợ thì vẫn dùng được panel, chỉ không có tô nền.

## 7. Mô hình dữ liệu

Bảng `sessions` và `login_tokens` mô tả trong docs/ARCHITECTURE.md. ID là UUID, thời gian là `timestamptz` UTC.

```sql
create table users (
  id          uuid primary key,
  email       text not null unique check (email = lower(email)),
  name        text not null,
  avatar_url  text,
  created_at  timestamptz not null default now()
);

create table projects (
  id           uuid primary key,
  name         text not null check (char_length(name) between 1 and 100),
  description  text not null default '' check (char_length(description) <= 500),
  created_by   uuid references users on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table memberships (
  project_id     uuid not null references projects on delete cascade,
  user_id        uuid not null references users on delete cascade,
  role           text not null check (role in ('admin', 'member')),
  email_enabled  boolean not null default true,
  joined_at      timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index on memberships (user_id);

create table invitations (
  id           uuid primary key,
  project_id   uuid not null references projects on delete cascade,
  email        text not null check (email = lower(email)),
  role         text not null check (role in ('admin', 'member')),
  token_hash   text not null unique,
  invited_by   uuid references users on delete set null,
  expires_at   timestamptz not null,
  accepted_at  timestamptz,
  declined_at  timestamptz,          -- người nhận từ chối; gửi lại hoặc mời lại thì về null
  send_failed  boolean not null default false,
  created_at   timestamptz not null default now()
);
-- Mỗi email có tối đa một lời mời chưa nhận trong một project.
-- Gửi lại = cập nhật token_hash và expires_at. Thu hồi = xoá dòng.
create unique index on invitations (project_id, email) where accepted_at is null;

create table documents (
  id           uuid primary key,
  project_id   uuid not null references projects on delete cascade,
  title        text not null check (char_length(title) between 1 and 200),
  format       text not null check (format in ('markdown', 'html')),
  created_by   uuid references users on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  link_role    text not null default 'restricted'   -- quyền của đường liên kết
    check (link_role in ('restricted', 'viewer', 'commenter', 'editor'))
);
create index on documents (project_id, updated_at desc);

-- Mời đích danh theo email, kể cả email chưa có tài khoản. Xoá tài khoản thì xoá các dòng theo email.
create table document_shares (
  document_id uuid not null references documents on delete cascade,
  email       text not null check (email = lower(email)),
  role        text not null check (role in ('viewer', 'commenter', 'editor')),
  invited_by  uuid references users on delete set null,
  send_failed boolean not null default false,
  created_at  timestamptz not null default now(),
  primary key (document_id, email)
);
create index document_shares_email on document_shares (email);

-- document_role(doc, usr): nơi DUY NHẤT tính vai trò thực trên tài liệu, trả 0 không có quyền, 1 viewer,
-- 2 commenter, 3 editor, 4 owner (null nếu tài liệu không tồn tại). Là lớn nhất của project, lời mời và link;
-- usr không có trong users (khách) thì link chỉ cho xem. Nằm trong SQL vì thông báo cũng cần mà không import được feature document.

create table document_versions (
  id           uuid primary key,
  document_id  uuid not null references documents on delete cascade,
  number       integer not null check (number > 0),
  filename     text not null,
  content      text not null,
  uploaded_by  uuid references users on delete set null,
  created_at   timestamptz not null default now(),
  unique (document_id, number),
  unique (document_id, id)
);

create table document_images (
  id             uuid primary key,   -- đổi mỗi lần thay ảnh, dùng cho ETag
  document_id    uuid not null,
  version_number integer not null,   -- version mới nhất lúc upload
  name           text not null,      -- tên file cuối, NFC, chữ thường
  content_type   text not null check (content_type in ('image/png', 'image/jpeg', 'image/gif', 'image/webp')),
  data           bytea not null check (octet_length(data) between 1 and 2097152),
  created_at     timestamptz not null default now(),
  unique (document_id, name, version_number),
  foreign key (document_id, version_number) references document_versions (document_id, number) on delete cascade
);
-- ảnh hiệu lực của version N: với mỗi name, dòng có version_number <= N lớn nhất

create table threads (
  id           uuid primary key,
  document_id  uuid not null references documents on delete cascade,
  version_id   uuid not null,
  anchor       jsonb,               -- null = comment cho cả tài liệu
  resolved_at  timestamptz,
  resolved_by  uuid references users on delete set null,
  suggestion   text check (char_length(suggestion) <= 2000),  -- nội dung thay cho đoạn, '' = xoá đoạn, null = thread thường
  decision     text check (decision in ('accepted', 'rejected')),
  created_at   timestamptz not null default now(),
  check (suggestion is null or anchor is not null),
  check (decision is null or suggestion is not null),
  -- Bảo đảm version thuộc đúng tài liệu.
  foreign key (document_id, version_id)
    references document_versions (document_id, id) on delete cascade
);
create index on threads (document_id);

create table comments (
  id          uuid primary key,     -- client tạo, để gửi lại không bị trùng
  thread_id   uuid not null references threads on delete cascade,
  author_id   uuid references users on delete set null,
  body        text not null check (char_length(body) <= 5000),
  created_at  timestamptz not null default now(),
  edited_at   timestamptz,
  deleted_at  timestamptz           -- khi xoá: body = ''
);
create index on comments (thread_id, created_at);

create table comment_mentions (
  comment_id  uuid not null references comments on delete cascade,
  user_id     uuid not null references users on delete cascade,
  primary key (comment_id, user_id)
);

-- Thông báo trong app. Mỗi người tối đa một dòng cho một comment; email gộp theo (user_id, document_id).
create table notifications (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users on delete cascade,
  document_id   uuid not null references documents on delete cascade,
  comment_id    uuid references comments on delete cascade,
  version_id    uuid references document_versions on delete cascade,
  kind          text not null check (kind in ('mention', 'reply', 'thread', 'version')),
  created_at    timestamptz not null default now(),
  read_at       timestamptz,
  email_done_at timestamptz,                        -- đã gửi, hoặc quyết định không gửi
  email_claimed_until timestamptz,                  -- một bản đang gửi giữ dòng đến mốc này (1 phút); hết mốc mà chưa xong thì gửi lại
  email_after   timestamptz not null default now(), -- mốc tính thời gian chờ, lùi lại khi gửi lỗi
  email_tries   smallint not null default 0,
  check (num_nonnulls(comment_id, version_id) = 1),
  unique (comment_id, user_id)
);
```

**Quy tắc cần transaction**

- **Tạo project:** tạo `projects` và membership admin cùng lúc.
- **Nhận lời mời:** khoá dòng lời mời, kiểm tra hạn và email, tạo membership, ghi `accepted_at`.
- **Nhận lời mời trong app:** như trên nhưng tìm theo `id` và email của người đang đăng nhập.
- **Thông báo:** ghi trong cùng transaction với comment hoặc version; mỗi người một dòng cho một comment, chỉ cho người có `document_role >= 2`.
- **Chia sẻ (mời, đổi vai trò, gỡ quyền, đặt link):** mở đầu bằng `projects.Touch`, kiểm tra lại quyền chia sẻ rồi mới ghi; email chỉ gửi sau khi commit. Lưu version, ảnh, comment, xoá tài liệu cũng kiểm tra lại quyền sau `Touch`: quyền vừa bị gỡ trong lúc render thì không ghi gì.
- **Xoá tài khoản:** khoá các project của mình (theo id, gồm cả project mình không là thành viên nhưng có dữ liệu bị cascade như lời mời tài liệu, comment, version) rồi khoá dòng user, xoá các lời mời đích danh theo email, tính lại project chỉ mình là admin, rồi xoá. Mọi transaction khác khoá project trước mọi thứ khác (`projects.Touch` là câu lệnh đầu).
- **Đổi vai trò, xoá thành viên, rời project:** khoá dòng `projects` rồi mới đếm admin. Nếu không, hai admin rời cùng lúc sẽ để lại project không có admin.
- **Upload version mới:** khoá dòng `documents` rồi lấy số version kế tiếp. Lưu từ trình sửa thì kiểm tra thêm version gốc sau khi khoá.
- **Chấp nhận đề xuất:** tạo version và đánh dấu thread cùng lúc.
- **Tạo thread:** tạo thread, comment đầu tiên và mention cùng lúc.

## 8. API

JSON, trừ upload dùng `multipart/form-data`. Mọi endpoint yêu cầu đăng nhập, trừ ba endpoint đọc có ghi "Khách+link" ở cột Quyền. "Vai trò" ở cột Quyền là vai trò thực trên tài liệu (mục 3). Endpoint xác thực và cấu trúc JSON nằm trong docs/ARCHITECTURE.md. "Chia sẻ được" là owner hoặc editor được mời đích danh.

| Method và path | Quyền | Mô tả |
|---|---|---|
| `GET /api/projects` | Đăng nhập | Project của tôi |
| `POST /api/projects` | Đăng nhập | Tạo project |
| `GET /api/projects/:id` | Member | Chi tiết và vai trò của tôi |
| `PATCH /api/projects/:id` | Admin | Sửa tên, mô tả |
| `DELETE /api/projects/:id` | Admin | Xoá |
| `GET /api/projects/:id/members` | Member | Danh sách thành viên |
| `PATCH /api/projects/:id/members/:userId` | Admin | Đổi vai trò |
| `DELETE /api/projects/:id/members/:userId` | Admin hoặc chính mình | Xoá hoặc rời |
| `PATCH /api/projects/:id/notifications` | Member | Bật/tắt email của mình |
| `GET /api/projects/:id/invitations` | Admin | Lời mời đang chờ |
| `POST /api/projects/:id/invitations` | Admin | Mời, trả kết quả từng email |
| `POST /api/invitations/:id/resend` | Admin | Gửi lại |
| `DELETE /api/invitations/:id` | Admin | Thu hồi |
| `POST /api/invitations/accept` | Đúng email | Nhận lời mời, token nằm trong body |
| `POST /api/invitations/decline`, `POST /api/invitations/:id/decline` | Đúng email | Từ chối lời mời |
| `GET /api/invitations` | Đăng nhập | Lời mời đang chờ gửi tới email của tôi |
| `POST /api/invitations/:id/accept` | Đúng email | Nhận lời mời trong app |
| `PATCH /api/auth/me` | Đăng nhập | Đổi tên hiển thị |
| `GET /api/auth/me/deletion` | Đăng nhập | Xem tác động của việc xoá tài khoản |
| `DELETE /api/auth/me` | Đăng nhập | Xoá tài khoản |
| `GET /api/notifications` | Đăng nhập | Hộp thông báo (50 mới nhất) và số chưa đọc |
| `POST /api/notifications/read` | Đăng nhập | Đánh dấu đã đọc theo `ids` hoặc `upTo` |
| `GET /api/projects/:id/documents` | Member | Danh sách tài liệu |
| `POST /api/projects/:id/documents` | Admin | Upload **một** file. Client gọi một lần cho mỗi file |
| `GET /api/documents/shared` | Đăng nhập | Tài liệu được mời đích danh tới email của tôi mà tôi không là thành viên project, `sharedAt` giảm dần |
| `GET /api/documents/:id` | viewer, Khách+link | Metadata, danh sách version, `role`, `canShare`, `linkRole`, `project` (null nếu không là thành viên). Viewer chỉ thấy version mới nhất và không thấy người sửa |
| `PATCH /api/documents/:id` | editor | Đổi tiêu đề |
| `DELETE /api/documents/:id` | owner | Xoá |
| `GET /api/documents/:id/people` | commenter | Người nhắc được: thành viên project và người được mời đã có tài khoản (vai trò thực từ commenter), theo tên |
| `GET /api/documents/:id/sharing` | chia sẻ được | `{linkRole, members (không có email), shares}` |
| `POST /api/documents/:id/shares` | chia sẻ được | `{emails, role}` (1–20 email), trả `{results}` từng email: `sent`, `invalid`, `already_member`, `send_failed`. Email chỉ nằm trong body |
| `PATCH /api/documents/:id/shares` | chia sẻ được | `{email, role}` đổi vai trò; email không có trong danh sách: 404 |
| `DELETE /api/documents/:id/shares` | chia sẻ được | `{email}` gỡ quyền, xoá lần nữa vẫn 204 |
| `PATCH /api/documents/:id/link` | chia sẻ được | `{role}` với `restricted`, `viewer`, `commenter`, `editor` |
| `POST /api/documents/:id/versions` | editor | Upload version mới. `?base=<versionId>` khi lưu từ trình sửa: 409 nếu đã có version mới hơn |
| `POST /api/documents/:id/preview` | editor | Tạo bản xem trước, `?mode=view` hoặc `edit` |
| `GET /api/previews/:id/render` | editor đã tạo | HTML của bản xem trước cho iframe |
| `POST /api/documents/:id/images` | editor | Upload **một** ảnh (field `file`) cho version mới nhất. Trả `{warnings}` còn lại. 415 nếu không phải PNG, JPEG, GIF, WebP (xét theo nội dung); 413 nếu quá 2 MB hoặc tổng ảnh đang dùng quá 7 MB; 400 nếu tài liệu không dùng ảnh tên này, tên trùng thư mục hoặc quá 50 ảnh |
| `GET /api/documents/:id/warnings` | editor | Cảnh báo của version mới nhất, tính theo ảnh đã có |
| `GET /api/versions/:id/render` | viewer (chỉ bản mới nhất), commenter, Khách+link | HTML cho iframe. Ảnh Markdown được nhúng có thêm `data-marko-img="<khoá ảnh>"` |
| `GET /api/versions/:id/download` | như `/render` | File gốc, luôn là `attachment` |
| `GET /api/documents/:id/threads` | commenter | Mọi thread và comment, hỗ trợ ETag cho polling |
| `POST /api/documents/:id/threads` | commenter | Tạo thread và comment đầu, có thể kèm đề xuất sửa |
| `PATCH /api/threads/:id` | commenter | `{ "resolved": true }` hoặc `false` |
| `POST /api/threads/:id/accept` | editor | Chấp nhận đề xuất: lưu file đã sửa thành version mới |
| `POST /api/threads/:id/reject` | editor | Từ chối đề xuất |
| `POST /api/threads/:id/comments` | commenter | Trả lời |
| `PATCH /api/comments/:id` | Tác giả (commenter) | Sửa |
| `DELETE /api/comments/:id` | Tác giả hoặc owner | Xoá |

**Lỗi** có dạng `{ "error": { "code": "LAST_ADMIN", "message": "..." } }`

| HTTP | Khi nào |
|---|---|
| 400 | Dữ liệu sai |
| 401 | Chưa đăng nhập; với khách mở tài liệu thì là mọi lỗi (không tồn tại, bị hạn chế, thiếu quyền), cùng một body |
| 403 | Có vai trò nhưng thiếu quyền, hoặc email không khớp lời mời |
| 404 | Không tồn tại hoặc người đã đăng nhập không có vai trò nào |
| 409 | `LAST_ADMIN`, `FORMAT_MISMATCH`, `VERSION_CONFLICT` |
| 410 | Lời mời hết hạn, đã dùng hoặc bị thu hồi |
| 413 | File quá lớn |
| 415 | Loại file hoặc encoding không hỗ trợ |
| 429 | Vượt giới hạn tần suất |

## 9. Bảo mật

- **XSS từ file upload:** các lớp bảo vệ ở mục 6.3. Đây là rủi ro lớn nhất của sản phẩm.
- **Token lời mời:** ngẫu nhiên tối thiểu 256 bit, database chỉ lưu hash SHA-256. Không ghi token vào log. Trang lời mời dùng `Referrer-Policy: no-referrer`.
- **Session:** cookie `HttpOnly`, `Secure`, `SameSite=Lax`. Request thay đổi dữ liệu phải kiểm tra header `Origin`.
- **IDOR:** mọi truy vấn theo ID phải lần ngược về tài liệu và tính vai trò thực bằng một hàm duy nhất (`document_role`, gọi qua `Service.Access`). `version_id` phải thuộc đúng tài liệu; người được mention phải có vai trò từ commenter trên tài liệu.
- **Đường liên kết:** ID tài liệu là UUIDv4. Khách chỉ có ba endpoint đọc; mọi endpoint ghi vẫn cần đăng nhập và `Origin`. Mọi response `/api/*` và `/p/*` có `X-Robots-Tag: noindex`. Không log email người được mời và không log IP khách.
- **Comment:** hiển thị dạng văn bản, không render HTML. Link tự động chỉ nhận `http` và `https`.
- **Giới hạn tần suất:** link đăng nhập 5 lần/giờ mỗi email; lời mời 100/ngày mỗi người; upload 60/giờ mỗi người; ảnh 200/giờ mỗi người; xem trước 120/giờ mỗi người; thời gian render 2 phút/giờ mỗi người; comment 30/phút mỗi người.
- **Khách mở tài liệu công khai:** mỗi lần mở là một tiến trình render con, nên khách chung hàng đợi riêng (một lượt, và chiếm một trong hai lượt đọc để người đăng nhập luôn còn chỗ), mỗi IP 2 phút/giờ và toàn bộ khách 20 phút/giờ; hết thì 429. IP chỉ nằm trong bộ nhớ (băm thành khoá bộ đếm) khoảng một giờ.
- **Email:** escape mọi dữ liệu do người dùng nhập, gồm tên project, tên tài liệu và tên hiển thị. Email chia sẻ không nêu tên project.
- **Rủi ro chấp nhận:** ảnh, font và CSS ngoài khiến máy chủ bên thứ ba thấy IP người đọc. Đặt `Referrer-Policy: no-referrer` trên iframe để không lộ URL tài liệu.

## 10. Yêu cầu phi chức năng

Các con số dưới đây là mục tiêu thiết kế, chưa được đo.

| Nhóm | Mục tiêu |
|---|---|
| Hiệu năng | Tài liệu 200 KB hiện nội dung trong 2 giây (p75, 4G). API comment dưới 300 ms (p95) |
| Quy mô MVP | 100 thành viên và 500 tài liệu mỗi project, 500 thread mỗi tài liệu |
| Trình duyệt | Hai phiên bản mới nhất của Chrome, Edge, Firefox, Safari, gồm cả mobile |
| Accessibility | WCAG 2.2 AA cho giao diện Marko. Mọi thread dùng được bằng bàn phím qua panel. Không phân biệt trạng thái chỉ bằng màu |
| Ngôn ngữ | Giao diện tiếng Việt. Tài liệu ngôn ngữ nào cũng được |
| Sao lưu | Database sao lưu hằng ngày bằng `scripts/backup.sh` (giữ 7 bản mới nhất), thử khôi phục bằng `scripts/restore-check.sh`. Xem README |
| Theo dõi | Ghi log lỗi server và lỗi gửi email. Không ghi nội dung tài liệu hay comment |

**Gửi email lỗi** không được làm hỏng thao tác chính: comment vẫn được lưu, thông báo trong app vẫn còn và lỗi được ghi log (không kèm nội dung). Email thông báo gửi lại tối đa 5 lần với thời gian chờ tăng dần. Với lời mời, admin thấy trạng thái lỗi và gửi lại được.

## 11. Trường hợp biên

| Tình huống | Hành vi |
|---|---|
| Có version mới khi người khác đang đọc | Hiện thông báo "Có version mới" kèm nút tải lại, không tự đổi trang |
| Đang gõ comment trên version vừa bị thay | Vẫn lưu với version gốc, sau đó tìm vị trí trong version mới |
| Hai admin upload version cùng lúc | Cả hai được lưu với số version liên tiếp |
| Hai admin cùng lưu từ trình sửa, hoặc cùng chấp nhận một đề xuất | Một người thành công, người kia nhận 409 và không mất nội dung đang sửa |
| Bấm gửi hai lần hoặc mạng gửi lại | Cùng ID comment thì chỉ tạo một comment |
| Tài liệu bị xoá khi đang đọc | Lần polling kế tiếp nhận `404` và hiện "Tài liệu không còn tồn tại" |
| Người bị xoá khỏi project được mời lại | Tạo membership mới, comment cũ vẫn thuộc về họ |
| Xoá ai khỏi project | Không gỡ quyền mời đích danh của họ ở từng tài liệu (giống Google); gỡ ở hộp "Chia sẻ" |
| Gỡ quyền sửa trong lúc người đó đang sửa hoặc lưu | Lưu bị từ chối (404 hoặc 403), phần đã viết vẫn ở bản nháp trên trình duyệt. Lưu version đang render lâu thì quyền được kiểm tra lại sau khi khoá project |
| Mở tài liệu bằng nhầm tài khoản (email khác email được mời) | 404 "không tìm thấy" kèm gợi ý đăng nhập bằng đúng email được mời |
| Mời email chưa có tài khoản | Lưu lại; tạo tài khoản đúng email đó là vào được ngay. Người chia sẻ thấy tên và ảnh của email đã có tài khoản ngay sau khi mời (dò được email nào có tài khoản, tối đa 100 lần mời mỗi ngày) |
| Khách sau cùng một IP chung (văn phòng, NAT) | Chung ngân sách render; tài liệu công khai rất đông người xem có thể gặp 429 |
| Mention người vừa rời project | Bỏ mention, vẫn lưu comment |
| Sửa comment để thêm mention | Chỉ báo người mới được mention (hộp thông báo và email); nếu người đó đã có thông báo cho comment này thì nó thành chưa đọc |
| Rời project hoặc comment bị xoá | Thông báo tương ứng biến mất khỏi hộp thông báo, số chưa đọc và email. Được mời lại thì thông báo cũ hiện lại |
| Hai admin cùng xoá tài khoản | Một người xoá được; người kia nhận lỗi nếu trở thành admin duy nhất của project còn thành viên khác, hoặc nhận yêu cầu xem lại danh sách project bị xoá theo |
| Tắt server | Chờ các email đang gửi dở rồi thoát; hàng chờ email nằm trong database nên bản chạy sau gửi tiếp. Bị giết giữa lúc gửi thì email đến muộn tối đa khoảng 1 phút, trùng tối đa một lần |
| File nhỏ nhưng làm render quá hạn (bảng quá nhiều cột, nhiều ký hiệu định dạng chưa đóng, HTML lồng quá 512 cấp) | Từ chối bằng 400 `DOCUMENT_TOO_COMPLEX` trong hạn `2 giây + 6 µs/byte`, không ảnh hưởng người khác |
| Hai ảnh cùng tên file ở khác thư mục (`a/x.png`, `b/x.png`) | Không nhúng ảnh nào, cảnh báo `DUPLICATE_IMAGES`; đổi tên một ảnh rồi upload lại tài liệu |
| Thay ảnh sau khi đã có version mới hơn | Ảnh gắn vào version mới nhất; version cũ giữ ảnh của nó. Thay ảnh ở version cũ không hỗ trợ |
| File không có nội dung hiển thị (Markdown rỗng sau sanitize, HTML không có chữ, ảnh hay script) | Từ chối upload và giải thích lý do |
| HTML dựng nội dung bằng JavaScript | Hiển thị bình thường. Comment được tìm lại vị trí sau khi DOM thay đổi |
| Đoạn được comment nằm trong tab đang ẩn | Thread vẫn có vị trí. Bấm vào thì báo đoạn này đang bị ẩn |
| Session hết hạn khi đang gõ | Giữ bản nháp trong trình duyệt, khôi phục sau khi đăng nhập lại |

## 12. Tiêu chí nghiệm thu MVP

**Luồng chính**

- [x] A tạo project, upload file `.md` và `.html`, mời B. B nhận email, tham gia và đọc được cả hai.
- [x] B bôi đen đoạn văn và comment. A thấy comment trong khoảng 10 giây và nhận được email.
- [x] A trả lời, resolve, mở lại. B thấy đúng trạng thái.
- [x] A chèn thêm đoạn văn ở đầu file và upload version mới. Comment của B vẫn nằm đúng đoạn cũ.
- [x] A xoá đoạn B đã comment và upload lại. Thread thành orphan, vẫn đọc được đoạn trích gốc.

**Quyền và bảo mật**

- [x] Mọi endpoint được test với bốn vai: chưa đăng nhập, người ngoài, member, admin.
- [x] C mở link mời của B thì không vào được project.
- [x] Không thể làm project mất admin cuối cùng, kể cả khi hai request chạy đồng thời.
- [x] Bộ file tấn công (`script`, `onerror`, `javascript:`, SVG có script, `iframe`, `form`, `base`) trong Markdown không chạy được code. Script trong HTML chạy nhưng không đọc được cookie, không gọi được API và không điều hướng được trang cha, cả trong app và khi mở thẳng URL render.

**Anchor (unit test)**

- [x] Đoạn lặp lại nhiều lần, đoạn đi qua nhiều thẻ, tiếng Việt dạng NFC và NFD, emoji, vùng chọn trong bảng và code block.
- [x] Trường hợp điểm bằng nhau trả về orphan, không đoán.

**Hiển thị**

- [x] File mẫu có đủ cú pháp ở VIEW-1 hiển thị đúng ở 375px và 1440px.

## 13. Kế hoạch triển khai

Mỗi bước kết thúc bằng một thứ chạy được.

| Bước | Nội dung | Xong khi |
|---|---|---|
| 1. Thử nghiệm anchor | Iframe sandbox, chọn chữ, tô nền, tìm lại đoạn văn. Chưa có database | Test anchor đạt với file `.md` và `.html` thật |
| 2. Nền tảng | Đăng nhập, project, phân quyền | Hai tài khoản không thấy project của nhau |
| 3. Tài liệu | Upload, version, pipeline, trang đọc | Bộ file tấn công bị chặn, file mẫu hiển thị đẹp |
| 4. Thành viên | Lời mời, email, quản lý vai trò | Luồng mời chạy với email thật |
| 5. Comment | Thread, trả lời, resolve, mention, polling, email | Mọi mục nghiệm thu ở phần 12 đạt |

Bước 1 làm trước vì rủi ro kỹ thuật cao nhất nằm ở đó. Nếu cách làm không ổn thì phát hiện sớm, trước khi xây phần còn lại.

## 14. Quyết định đã chốt

| # | Câu hỏi | Quyết định | Nếu đổi |
|---|---|---|---|
| D1 | File HTML có được chạy JavaScript không? | Được, trong iframe cách ly (mục 6.3) | Sanitize HTML giống Markdown, mất biểu đồ và tab tương tác |
| D2 | Admin upload version mới và giữ comment cũ? | Có | Nếu bỏ, phần anchor đơn giản hơn nhiều nhưng mỗi lần sửa là mất góp ý |
| D3 | Có nhiều admin trong một project không? | Có, các admin ngang quyền, kể cả với người tạo | Thêm vai trò Owner không thể bị admin khác xoá |
| D4 | Member có được upload không? | Không ở mức project. Từng tài liệu thì ai được mời làm editor đều upload version mới được | Nới quyền ở DOC-1 và DOC-5 |
| D5 | Ảnh đường dẫn tương đối có cần ngay không? | Có, lưu trong Postgres và nhúng `data:` (DOC-9), không thêm object storage | Chuyển sang object storage nếu database và file sao lưu phình nhanh |
| D6 | Cập nhật comment sau khoảng 10 giây có đủ không? | Đủ | Dùng WebSocket hoặc SSE, thêm hạ tầng |
| D7 | Chia sẻ theo tài liệu thay vì chỉ theo project? | Có: mời đích danh theo email và đường liên kết, bốn vai trò viewer < commenter < editor < owner, vai trò thực là lớn nhất của ba nguồn (mục 3). Không có "yêu cầu quyền truy cập", hạn của quyền, chặn editor chia sẻ tiếp, chặn viewer tải về, chế độ "Đề xuất" hay tự rời | Thêm từng thứ vào `document_shares` và `document_role` |
