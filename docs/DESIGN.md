# Marko: quy tắc giao diện

Hướng thiết kế: giấy và Swiss. Nền giấy, chữ mực navy, lưới rõ, không gradient, gần như không đổ bóng.
Các quy tắc lấy từ skill ui-ux-pro-max: phong cách E-Ink/Paper kết hợp Swiss, cặp font "Vietnamese Friendly" (Be Vietnam Pro).
Token nằm ở `frontend/src/index.css`. Đổi giao diện thì sửa file này cùng lúc.

## Màu

| Token | Giá trị | Dùng cho |
|---|---|---|
| background | #fbfaf7 | nền trang |
| card | #ffffff | bề mặt thẻ, ô nhập |
| secondary, accent | #f1efe9 | mục đang chọn ở sidebar, hover, panel phụ |
| foreground | #1d1b33 | chữ chính |
| muted-foreground | #5c5a6b | chữ phụ |
| primary | #231f55 | nút chính, viền chọn |
| border | #e5e2da | đường kẻ |
| input | #8f8c99 | viền ô nhập |
| destructive | #b3261e | nút xoá |
| marker | #ffd84d | bút dạ |

Vàng `marker` chỉ dùng cho: đoạn đang đọc hoặc được trích, tab, mục lục và quote của thread đang chọn, số và nhãn chưa đọc, logo, hero và nút CTA trang chủ. Chỗ khác dùng mực: số thread mở là chữ đậm, kéo thả là viền mực và nền `accent`, mục sidebar đang chọn là `bg-secondary` và chữ đậm vừa. Không dùng màu làm tín hiệu duy nhất.

## Chữ, khoảng cách, bo góc

- Cỡ chữ: 12, 14, 16, 18, 24, 28. Trang chủ được lớn hơn.
- Độ đậm: 400, 500, 600.
- Bề mặt `rounded-xl`, điều khiển `rounded-md`.
- Bề mặt là `border bg-card`, không đổ bóng.

## Chạm và breakpoint

- Màn cảm ứng: `pointer-coarse:min-h-11` đã nằm trong Button, Input, Select, menu. Switch có vùng bấm lớn hơn hình.
- Giữ `h-11 sm:h-9` ở chỗ test đo 44px mà không có cảm ứng (nút thêm ảnh, nút và link ở trang chủ).
- `lg` (1024): sidebar và các cột của trang đọc. `xl` (1280): hai cột ở trang thành viên.

## Điều hướng và nút

- Sidebar dùng `components/ui/sidebar` (shadcn, bản Radix), là nơi duy nhất chứa điều hướng. Không lặp lại thành tab hay menu trong trang.
- Thứ tự: logo; "Tất cả project"; danh sách project, project đang mở có mục con Tài liệu, Thành viên, Cài đặt; chân sidebar là tài khoản và đăng xuất.
- Từ `lg`: rộng 256, thu gọn còn 60 bằng nút ở thanh trên hoặc Ctrl+B, trạng thái lưu trong trình duyệt. Khi thu gọn chỉ còn icon kèm tooltip, và chỉ giữ project đang mở.
- Dưới `lg`: nút ở thanh trên mở sidebar thành Sheet. Chọn mục thì Sheet đóng, focus về nút đó.
- Mục của trang đang mở có nền `accent`, chữ đậm vừa và `aria-current="page"`. Project đang mở chỉ có chữ đậm vừa.
- Thanh trên chỉ có nút sidebar, logo (dưới `lg`) và chuông.
- Mỗi khối có một nút chính.
- Nút mở thao tác xoá là `destructive-outline`. Chỉ nút xác nhận trong hộp thoại mới đỏ đặc.

## Form

- Không khoá nút chỉ vì ô còn trống. Bấm gửi khi trống thì hiện lỗi dưới ô, đưa focus vào ô đó, lỗi tự mất khi người dùng gõ.
- Chỉ khoá nút khi đang gửi.

## Trạng thái

- Đang tải: `LoadingState` với khung xương giống màn thật.
- Trống: nói rõ việc tiếp theo.
- Lỗi: nói chuyện gì xảy ra và cho cách thử lại.

## Trang đọc

- Iframe tài liệu giữ nguyên sandbox, không thêm quyền.
- Thanh trên (từ `lg`): một hàng, link về project rồi tới tên tài liệu là chữ đậm nhất. Các nút không viền; vạch dọc tách nút của tài liệu với thông báo và tài khoản. Tài khoản chỉ hiện avatar.
- Bên trái là "đang ở đâu": link về project (hoặc logo khi người xem ngoài project), tên tài liệu, version bằng chữ phụ. Bên phải là "làm gì": trạng thái nháp và Lưu khi đang sửa, menu **Chế độ** (chỉ editor, `aria-label` "Chế độ: Chỉnh sửa" hoặc "Chế độ: Xem"), nút Thread kèm số đang mở, **Chia sẻ**, menu "…", chuông và avatar.
- Cả trang chỉ có một menu "…" của tài liệu. Việc ít dùng nằm ở đó: xem trước, mã nguồn, bỏ thay đổi (khi sửa), tải về, đổi tên, upload, thêm ảnh. Người không có menu này thấy nút Tải về riêng.
- Nút Lưu chỉ tô đậm khi có thay đổi chưa lưu. Khi đó nó là nút chính duy nhất của trang.
- Thanh trên cao 48, thanh công cụ cao 40 với nút 32, bắt đầu bằng Hoàn tác và Làm lại. Đầu cột thread cao bằng thanh công cụ. Khách thấy nút đăng nhập ("Đăng nhập", "Đăng nhập để bình luận" hoặc "Đăng nhập để sửa" tuỳ quyền của link) thay cho chuông và avatar.
- Hộp **Chia sẻ**: ô email và chọn vai trò, danh sách người có quyền (thành viên project là chữ tĩnh, người được mời có ô chọn vai trò kèm "Xoá quyền"), quyền truy cập chung "Hạn chế" hoặc "Bất kỳ ai có đường liên kết", chân hộp có "Sao chép đường liên kết" và "Xong". Không cập nhật lạc quan: dòng đang lưu bị khoá.
- Dưới `lg` (kể cả 375px) mọi nút của thanh trên cao 44px. "Chia sẻ" và đăng nhập ở hàng một, chỉ hiện biểu tượng kèm `aria-label`. Hàng hai có Mục lục, version, Tải về, Chế độ, Thread.
- Cột mục lục rộng 256, mỗi dòng cao 28 từ `lg`. H1 duy nhất ở đầu không hiện vì trùng tên tài liệu. Mục đang đọc có nền vàng, cả khi xem lẫn khi sửa Markdown.
- Cột thread rộng 352, chỉ mở sẵn khi có thread đang mở hoặc comment viết dở. Còn lại thì ẩn, mở bằng nút Thread, hoặc tự mở khi bắt đầu comment hay mở link tới thread. Khi đang đọc, cột không tự mở hay đóng.
- Tay nắm của thanh kéo chỉ hiện khi rê chuột, focus hoặc trên màn cảm ứng.
- Không đổi id panel, kích thước và nhãn thanh kéo khi chỉnh giao diện.
