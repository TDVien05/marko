# Tài liệu mẫu E2E

Trang này dùng để kiểm thử luồng comment. Chữ có dấu: ắ, ộ, ữ, đ, Đ, và ký tự Unicode.

## Cú pháp cơ bản

Chữ **đậm**, chữ *nghiêng*, ~~gạch ngang~~ và `mã nội tuyến`.

Đoạn văn này sẽ được góp ý trong bài kiểm thử E2E.

Đoạn thứ hai có [liên kết ra ngoài](https://example.com/), [liên kết tới mục](#ket-thuc) và đường dẫn tự động https://example.org/tu-dong.

> Trích dẫn cấp một.
>
> > Trích dẫn lồng nhau.

- Gạch đầu dòng một
- Gạch đầu dòng hai
  - Mục con

1. Số thứ nhất
2. Số thứ hai

- [x] Đã xong
- [ ] Chưa xong

### Bảng rộng

| Cột A | Cột B | Cột C | Cột D | Cột E | Cột F | Cột G | Cột H | Cột I | Cột J |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |

### Mã nguồn

```ts
function chao(ten: string): string {
  return `Xin chào, ${ten}`
}
```

### Chú thích

Văn bản có chú thích[^1].

[^1]: Đây là nội dung chú thích.

### Ảnh lỗi

![Ảnh không tồn tại](./khong-co-anh.png)

## Kết thúc

Đoạn cuối cùng của tài liệu.
