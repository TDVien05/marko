# Marko: hướng dẫn cho agent

Web app đọc và comment tài liệu Markdown/HTML theo project.

- Yêu cầu sản phẩm: [SPEC.md](SPEC.md)
- Hợp đồng kỹ thuật (API JSON, cấu trúc code, message của viewer): [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Quy tắc giao diện: [docs/DESIGN.md](docs/DESIGN.md)

Đổi API hoặc message thì sửa `docs/ARCHITECTURE.md` trong cùng thay đổi.

## Phân việc

| Việc | Model | Effort |
|---|---|---|
| Lập kế hoạch, thiết kế, review | Opus 5.6 | high |
| Viết code | Sonnet 5.6 | medium |
| Viết test | Haiku 5.5 | mặc định |

Khi chạy `/goal`, dùng tool `Agent` của Claude để giao việc theo bảng trên:

1. Kế hoạch: `model: "opus"`, `effort: "high"`. Kết quả phải nêu file cần sửa, hợp đồng API và tiêu chí xong.
2. Code: `model: "sonnet"`, `effort: "medium"`. Chỉ chạy song song các phần không sửa chung file, ví dụ `backend/` và `frontend/`.
3. Test: `model: "haiku"`, giao sau khi code xong. Agent viết test không sửa code sản phẩm để test pass; thấy lỗi thì báo lại.
4. Phiên chính đọc lại diff, tự chạy các lệnh kiểm tra bên dưới rồi mới báo xong.

Tool `Agent` chỉ nhận tên họ model (`opus`, `sonnet`, `haiku`), không ghim được số phiên bản.

## Lệnh

Go chạy trong Docker, máy không cần cài Go.

```bash
docker compose up -d                              # db, mailpit, api (http://localhost:8080)
docker compose restart api                        # nạp lại code Go
docker compose exec api go vet ./...
docker compose exec api go test ./...
docker compose exec api gofmt -l .

cd frontend
npm install
npm run dev                                       # http://localhost:5173
npm run build                                     # typecheck, build viewer và app
npm test
npm run test:e2e                                  # cần docker compose và npm run dev đang chạy
```

Email dev xem ở http://localhost:8025, trừ khi `.env` đặt `RESEND_API_KEY` hoặc `SMTP_*` để gửi thật. Khi đó không chạy E2E: test cần Mailpit và dùng địa chỉ giả.

## Quy ước

**Backend** (`backend/internal/features/<feature>/`)

- `controller.go`: đọc request, gọi service, ghi response. Không có SQL hay luật nghiệp vụ.
- `service.go`: luật nghiệp vụ, phân quyền, transaction.
- `repository.go`: chỉ SQL.
- Feature gọi nhau qua service, không gọi repository của feature khác.
- Mọi truy cập theo ID phải kiểm tra membership: người ngoài nhận 404, thiếu quyền nhận 403.

**Frontend** (`frontend/src/features/<feature>/`)

- Mỗi feature có `api.ts` (gọi API và hook TanStack Query), `components/`, `pages/`.
- Dùng component shadcn/ui trong `src/components/ui` trước khi tự viết. Thêm bằng `npx shadcn@latest add <tên>`.
- Giao diện bằng tiếng Việt.

**Bảo mật, không được phá**

- Iframe tài liệu không bao giờ có `allow-same-origin`, `allow-forms`, `allow-top-navigation`.
- Message từ iframe là dữ liệu không tin cậy.
- Không ghi token, nội dung tài liệu hay comment vào log.
- `backend/internal/features/document/viewer/viewer.js` là file build từ `frontend/src/viewer`. Không sửa tay, chạy `npm run build:viewer`.
