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

- Sidebar liệt kê project. Tab nằm trong một project.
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
- Cột mục lục rộng 256, cột thread rộng 352.
- Không đổi id panel, kích thước và nhãn thanh kéo khi chỉnh giao diện.
