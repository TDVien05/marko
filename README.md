# Marko

Web app để một nhóm đọc và góp ý trên tài liệu Markdown/HTML. Admin tạo project, mời thành viên bằng email và upload file `.md`/`.html`; mọi người bôi đen đoạn văn để comment, trả lời, resolve như Google Docs. Khi có version mới, comment cũ vẫn bám đúng đoạn văn.

- Yêu cầu sản phẩm: [SPEC.md](SPEC.md)
- Hợp đồng kỹ thuật (API, mã lỗi, message của viewer): [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Quy ước cho agent: [AGENTS.md](AGENTS.md)

Backend viết bằng Go (`net/http`, pgx, goose), frontend bằng React + Vite, cơ sở dữ liệu PostgreSQL 16.

## Chạy môi trường dev

Chỉ cần Docker. Máy không cần cài Go.

```bash
cp .env.example .env          # tuỳ chọn, có giá trị mặc định cho dev
docker compose up -d          # db, mailpit, api
```

| Dịch vụ | Địa chỉ |
|---|---|
| API | http://localhost:8080 |
| Xem email dev (Mailpit) | http://localhost:8025 |
| PostgreSQL | `localhost:5432`, user/mật khẩu/db đều là `marko` |

Frontend chạy riêng, Vite proxy `/api` sang `:8080`:

```bash
cd frontend
npm install
npm run dev                   # http://localhost:5173
```

Mở http://localhost:5173, nhập email, lấy link đăng nhập trong Mailpit.

Muốn gửi mail thật, ví dụ qua Resend: đặt `RESEND_API_KEY` (hoặc `SMTP_*`) và `MAIL_FROM` trong `.env` theo mẫu ở `.env.example`, rồi chạy `docker compose up -d api`. Khi đó Mailpit không nhận mail nữa. **Không chạy `npm run test:e2e` với cấu hình này**: test đọc mail từ Mailpit và dùng địa chỉ giả, mail gửi thật sẽ bị trả về.

Lệnh hay dùng:

```bash
docker compose restart api                  # nạp lại code Go
docker compose exec api go vet ./...
docker compose exec api go test ./...
docker compose exec api gofmt -l .
docker compose logs -f api
```

`backend/internal/features/document/viewer/viewer.js` được sinh từ `frontend/src/viewer` bằng `npm run build:viewer`. Không sửa tay. File này được commit để backend build được mà không cần Node.

## Biến môi trường

| Biến | Mặc định | Ghi chú |
|---|---|---|
| `DATABASE_URL` | (bắt buộc) | ví dụ `postgres://marko:marko@db:5432/marko?sslmode=disable` |
| `APP_ORIGIN` | `http://localhost:5173` | origin duy nhất của app, không có dấu `/` cuối. Dùng cho link email, kiểm tra header `Origin`, `postMessage`. Là `https` thì cookie có cờ `Secure` |
| `PORT` | `8080` | |
| `RESEND_API_KEY` | trống | có giá trị thì gửi qua HTTPS API của Resend, bỏ qua `SMTP_*`. Cần cho nơi chặn SMTP như Railway gói Free, Trial, Hobby |
| `SMTP_HOST`, `SMTP_PORT` | `localhost`, `1025` | cổng 465 dùng TLS ngầm định, các cổng khác dùng STARTTLS nếu máy chủ hỗ trợ |
| `SMTP_USER`, `SMTP_PASSWORD` | trống | có `SMTP_USER` thì bắt buộc TLS/STARTTLS |
| `MAIL_FROM` | `Marko <no-reply@localhost>` | |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | trống | trống thì ẩn nút đăng nhập Google |
| `STATIC_DIR` | trống | production: thư mục frontend đã build. Có giá trị thì backend phục vụ luôn SPA |
| `NOTIFY_DELAY` | `2m` (Compose dev: `1s`) | thời gian gộp email thông báo: nhiều comment trong khoảng này thành một email. Dạng `time.ParseDuration`, tối thiểu `1s` |
| `TRUST_PROXY` | `false` | xem bên dưới |

**`TRUST_PROXY`**: mặc định IP client lấy từ `RemoteAddr`. Chỉ đặt `true` khi app nằm sau reverse proxy tin cậy luôn ghi đè `X-Real-IP` (Railway làm sẵn việc này); nếu không, ai cũng giả được IP để né giới hạn tần suất. Khi bật, giới hạn đăng nhập còn dùng header `X-Vercel-Forwarded-For` (IP người dùng do Vercel ghi) nếu hợp lệ. Người gọi thẳng `api.` giả được header này nên bị chặn ở 600 lần/giờ mỗi IP kết nối thay vì 30.

## Build và chạy production

Một image duy nhất, một origin: backend phục vụ cả API lẫn frontend.

```bash
docker build -t marko .
docker run -d --name marko -p 8080:8080 \
  -e DATABASE_URL='postgres://USER:PASS@HOST:5432/marko?sslmode=require' \
  -e APP_ORIGIN='https://marko.example.com' \
  -e SMTP_HOST=smtp.example.com -e SMTP_PORT=587 \
  -e SMTP_USER=... -e SMTP_PASSWORD=... \
  -e MAIL_FROM='Marko <no-reply@example.com>' \
  marko
```

- Migration chạy tự động khi khởi động.
- Image chạy bằng user không phải root. Đặt TLS (https) ở reverse proxy phía trước và đặt `APP_ORIGIN` đúng địa chỉ công khai.
- Tắt server (SIGTERM) chờ các email đang gửi dở rồi thoát, không xả hàng chờ email thông báo: hàng chờ nằm trong database và bản chạy sau gửi tiếp. Bị giết giữa lúc gửi thì email đến muộn tối đa khoảng 1 phút.
- Mỗi tài liệu được render trong một tiến trình con của chính binary `/app/marko` (tối đa 3 con cùng lúc, mỗi con tới 1 GB RAM). Nên có ít nhất 2 GB RAM.
- Hàng chờ email thông báo nằm trong database và dùng cơ chế nhận việc rồi mới gửi, nên hai bản chạy chồng nhau lúc deploy không gửi trùng. Bộ đếm giới hạn tần suất thì vẫn nằm trong bộ nhớ, nên vẫn chỉ chạy một instance.

### Railway

Một service build từ `Dockerfile` ở thư mục gốc, phục vụ cả frontend lẫn API, và một database Postgres trong cùng project. Chỉ chạy **một** replica, vì giới hạn tần suất nằm trong bộ nhớ.

| Biến | Giá trị |
|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
| `APP_ORIGIN` | `https://<tên miền>`, không có `/` cuối |
| `RESEND_API_KEY` | API key của Resend |
| `MAIL_FROM` | `Marko <no-reply@<tên miền đã xác minh trên Resend>>` |
| `TRUST_PROXY` | `true` |

Healthcheck path: `/api/health`.

### Frontend trên Vercel, backend trên Railway

Trình duyệt chỉ thấy một origin: `https://marko.vientruong.site` (Vercel). `frontend/vercel.json` chuyển tiếp `/api/*` sang `https://api.marko.vientruong.site` (Railway), nên không cần CORS và cookie vẫn cùng origin.

- Vercel: Root Directory là `frontend`. Không cần biến môi trường.
- Railway: `APP_ORIGIN` là địa chỉ **Vercel**, không phải `api.`.
- Đổi tên miền backend thì sửa `destination` trong `frontend/vercel.json`. Đổi CSP thì sửa cả `vercel.json` lẫn `appCSP` trong `httpx/middleware.go`.
- Giới hạn: Railway chỉ thấy IP của Vercel, nên giới hạn đăng nhập dùng `X-Vercel-Forwarded-For` để tách từng người dùng (30 lần/giờ mỗi IP người dùng, trần 600 lần/giờ mỗi IP Vercel). Nếu Railway bỏ header này thì quay về 30 lần/giờ theo IP Vercel, nhiều người dùng chung. Giới hạn 5 lần/giờ mỗi email luôn đúng.

## Đăng nhập Google

1. Vào Google Cloud Console, tạo OAuth client loại "Web application".
2. Thêm **Authorized redirect URI**: `<APP_ORIGIN>/api/auth/google/callback` (dev: `http://localhost:5173/api/auth/google/callback`).
3. Đặt `GOOGLE_CLIENT_ID` và `GOOGLE_CLIENT_SECRET`, khởi động lại `api`.

Chỉ chấp nhận tài khoản có `email_verified`. Tài khoản được khớp theo email với tài khoản đăng nhập bằng link.

## Sao lưu và khôi phục

Hai script bash (Git Bash trên Windows) chạy `pg_dump` và `pg_restore` trong container `postgres:16-alpine`, nên cần Docker đang chạy. Đặt `PG_IMAGE` nếu server Postgres mới hơn 16 (`pg_dump` từ chối server mới hơn nó).

```bash
export DATABASE_URL='postgres://marko:marko@host.docker.internal:5432/marko?sslmode=disable'   # dev
bash scripts/backup.sh [thư mục]        # mặc định ./backups: marko-<UTC>.dump, giữ 7 bản mới nhất
bash scripts/restore-check.sh backups/marko-....dump   # khôi phục vào Postgres tạm, so số dòng từng bảng
```

- Dev: dùng `host.docker.internal`, không dùng `localhost` (trong container đó là chính nó). Railway: dùng URL công khai của Postgres với `sslmode=require`.
- Mật khẩu trong `DATABASE_URL` được tách sang `PGPASSWORD`, không hiện trong danh sách tiến trình. Script lỗi thì thoát khác 0, không đụng bản cũ và không in URL.
- Để `DATABASE_URL` trong `~/.marko-backup.env` (`chmod 600`, ngoài repo). Ví dụ cron: `0 3 * * * . ~/.marko-backup.env && export DATABASE_URL && bash /đường/dẫn/marko/scripts/backup.sh ~/marko-backups`. Windows chạy từ PowerShell (Git Bash sẽ đổi `/Create` thành đường dẫn): `schtasks /Create /SC DAILY /ST 03:00 /TN MarkoBackup /TR "bash -lc '...'"`. Chạy mỗi ngày một lần, vì script giữ 7 **bản** chứ không phải 7 ngày.
- Khôi phục thật vào một database **trống** (tạo Postgres mới, khôi phục xong mới trỏ `DATABASE_URL` của api sang), với URL đó trong `DATABASE_URL`: `bash -c '. scripts/_pg.sh; pg pg_restore --no-owner --no-acl --exit-on-error -d "$db_url"' < backups/marko-....dump`.
- `restore-check` so với database đang chạy, nên chạy ngay sau backup. Có người dùng cùng lúc thì `sessions` hay `comments` có thể lệch.
- File dump chứa toàn bộ tài liệu, email và ảnh: để ngoài repo, trên ổ đĩa mã hoá.
- Railway có [backup sẵn](https://docs.railway.com/volumes/backups) (tab Backups, giữ 6 ngày, tính tiền theo dung lượng, chỉ khôi phục trong cùng project và environment). Xoá volume thì mất cả backup, nên vẫn cần bản dump ở ngoài.

## Giới hạn

- File upload: `.md`, `.markdown`, `.html`, `.htm`; tối đa 2 MB mỗi file, UTF-8 hợp lệ, không có ký tự NUL.
- Body JSON tối đa 64 KB. Comment 1 đến 5.000 ký tự. Vùng chọn tối đa 2.000 ký tự.
- Mỗi lần mời tối đa 20 email. Lời mời hết hạn sau 7 ngày, link đăng nhập sau 15 phút, session sau 30 ngày không dùng.
- Giới hạn tần suất (lưu trong bộ nhớ, **chỉ đúng khi chạy một instance**): link đăng nhập 5 lần/giờ mỗi email và 30 lần/giờ mỗi IP người dùng (qua Vercel thêm trần 600 lần/giờ mỗi IP kết nối); lời mời 100/ngày mỗi người; upload 60/giờ mỗi người; comment 30/phút mỗi người. Chạy nhiều instance thì phải chuyển bộ đếm sang Redis hoặc Postgres.
- Ảnh trong tài liệu: `https`, `data:`, hoặc ảnh cục bộ do admin upload kèm (PNG, JPEG, GIF, WebP; tối đa 2 MB mỗi ảnh, 7 MB và 50 ảnh mỗi tài liệu, 200 ảnh/giờ mỗi người). Ảnh khớp theo tên file cuối, không phân biệt hoa thường, thư mục bị bỏ qua; hai ảnh cùng tên ở khác thư mục thì phải đổi tên. Ảnh nằm trong Postgres nên database và file sao lưu lớn nhanh hơn: theo dõi dung lượng volume. Ảnh chưa có hiện khung thay thế.
- File tải về là file gốc, không kèm ảnh.
- File HTML được chạy script trong iframe sandbox (không có `allow-same-origin`), không gọi được mạng. Xem SPEC mục 6.3.
