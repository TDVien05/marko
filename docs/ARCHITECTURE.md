# Marko: hợp đồng kỹ thuật

Bổ sung cho [SPEC.md](../SPEC.md). Phạm vi hiện tại là các yêu cầu P0.

## 1. Cấu trúc

```text
docker-compose.yml        db (postgres:16-alpine), mailpit, api (golang:1.26, mount source)
Dockerfile                production: build frontend + Go -> một image, một origin
frontend/vercel.json      frontend trên Vercel: chuyển /api sang backend, SPA fallback, header bảo mật
backend/                  module "marko"
  cmd/server/main.go      nối dependency, graceful shutdown
  migrations/             *.sql, embed, goose chạy khi khởi động
  internal/platform/      config, db, httpx (router, lỗi, middleware), mail, ratelimit, token
  internal/features/
    auth/ project/ member/ invitation/ document/ comment/ notification/
      controller.go service.go repository.go model.go
    document/render/      markdown.go html.go theme.css
    document/viewer/      viewer.js (build từ frontend), embed.go
frontend/
  src/app/                router, providers, layout
  src/components/ui/      shadcn/ui
  src/lib/                api client, tiện ích
  src/features/
    auth/ projects/ members/ invitations/ documents/ reader/ comments/
  src/viewer/             anchor.ts (hàm thuần), viewer.ts (chạy trong iframe), protocol.ts
  e2e/                    Playwright
```

`protocol.ts` là định nghĩa kiểu message duy nhất, cả `viewer/` và `features/reader/` cùng import.

## 2. Cấu hình (biến môi trường)

| Biến | Dev | Ghi chú |
|---|---|---|
| `DATABASE_URL` | trỏ tới service `db` | bắt buộc |
| `APP_ORIGIN` | `http://localhost:5173` | origin duy nhất của app; dùng cho link email, kiểm tra Origin, postMessage |
| `PORT` | `8080` | |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | mailpit:1025 | có user thì bắt buộc STARTTLS hoặc TLS |
| `RESEND_API_KEY` | trống | có giá trị thì gửi qua HTTPS API của Resend thay cho SMTP |
| `TRUST_PROXY` | `false` | `true` thì IP kết nối lấy từ `X-Real-IP`, IP người dùng lấy từ `X-Vercel-Forwarded-For` nếu có |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | trống | trống thì ẩn nút Google |
| `STATIC_DIR` | trống | production: thư mục frontend đã build |

Cookie có `Secure` khi `APP_ORIGIN` là `https`. Redirect URI của Google: `<APP_ORIGIN>/api/auth/google/callback`. Vite proxy `/api` sang `:8080`.

## 3. Quy tắc HTTP chung

- JSON camelCase. Thời gian RFC 3339 UTC. Danh sách rỗng là `[]`, không phải `null`.
- Lỗi: `{"error":{"code":"...","message":"tiếng Việt"}}`. Mã: `INVALID_INPUT` 400, `UNAUTHENTICATED` 401, `FORBIDDEN` 403, `EMAIL_MISMATCH` 403, `ORIGIN_MISMATCH` 403, `NOT_FOUND` 404, `LAST_ADMIN` `FORMAT_MISMATCH` `NAME_REQUIRED` `CONFLICT` 409, `INVITE_GONE` `LOGIN_LINK_GONE` 410, `FILE_TOO_LARGE` 413, `UNSUPPORTED_FILE` 415, `EMPTY_DOCUMENT` 400, `RATE_LIMITED` 429, `INTERNAL` 500.
- ID sai định dạng UUID: 404.
- `POST`, `PATCH`, `DELETE` phải có header `Origin` bằng `APP_ORIGIN`.
- Body JSON tối đa 64 KB. Upload tối đa 2 MB nội dung file.
- Thành công không có dữ liệu: 204.
- Log gồm method, route pattern, status, thời gian. Không log path thật, query hay body.
- App và static có header: `Content-Security-Policy: default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; frame-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`.
- Giới hạn tần suất lưu trong bộ nhớ (một instance), mức như SPEC mục 9. Thêm giới hạn link đăng nhập 30 lần/giờ mỗi IP người dùng; khi đi qua Vercel thêm trần 600 lần/giờ mỗi IP kết nối.

## 4. Kiểu dữ liệu

```ts
type Role = "admin" | "member"
type User = { id: string; email: string; name: string; avatarUrl: string | null }
type Person = { id: string; name: string; avatarUrl: string | null }   // null khi tài khoản đã xoá
type Project = {
  id: string; name: string; description: string; role: Role; emailEnabled: boolean
  memberCount: number; documentCount: number; updatedAt: string
}
type Member = Person & { email: string; role: Role; joinedAt: string }
type Invitation = {
  id: string; email: string; role: Role; invitedBy: Person | null
  expiresAt: string; expired: boolean; sendFailed: boolean; createdAt: string
}
type Doc = {
  id: string; projectId: string; title: string; format: "markdown" | "html"
  openThreadCount: number; latestVersion: number
  updatedBy: Person | null; updatedAt: string            // của version mới nhất
}
type Version = { id: string; number: number; filename: string; uploadedBy: Person | null; createdAt: string }
type Warning = { code: "RELATIVE_IMAGES" | "RELATIVE_ASSETS" | "SCRIPTS_REMOVED"; count: number }
type Anchor = { exact: string; prefix: string; suffix: string; start: number; end: number }
type Comment = {
  id: string; author: Person | null; body: string        // "" khi deleted
  mentions: Person[]; createdAt: string; editedAt: string | null; deleted: boolean
}
type Thread = {
  id: string; versionId: string; versionNumber: number; anchor: Anchor | null
  resolvedAt: string | null; resolvedBy: Person | null; createdAt: string; comments: Comment[]
}
```

## 5. Endpoint

### Auth

| Endpoint | Body | Kết quả |
|---|---|---|
| `GET /api/auth/config` | | `{google: boolean}` |
| `GET /api/auth/me` | | `User` hoặc 401 |
| `POST /api/auth/magic-link` | `{email, next?}` | 204, luôn giống nhau dù email có tài khoản hay không |
| `POST /api/auth/verify` | `{token, name?}` | `{user, next}` và cookie. Chưa có tài khoản mà thiếu `name`: 409 `NAME_REQUIRED`, token **chưa** bị dùng |
| `POST /api/auth/logout` | | 204 |
| `GET /api/auth/google?next=` | | redirect, dùng state, nonce, PKCE; lỗi về `/login?error=google`, kèm `&next=` nếu có |
| `GET /api/auth/google/callback` | | redirect về `next`; lỗi về `/login?error=google`, kèm `&next=` nếu có |

- Link trong email: `<APP_ORIGIN>/auth/verify?token=...`. Trang này có nút "Đăng nhập", không tự gửi, vì bộ quét email có thể mở link.
- `next` phải là đường dẫn nội bộ: bắt đầu bằng một `/`, không có `//`, `\` hay ký tự điều khiển. Sai thì dùng `/`.
- Token và session ngẫu nhiên 256 bit, chỉ lưu SHA-256. Session gia hạn khi `last_used_at` cũ hơn 1 giờ, hết hạn sau 30 ngày không dùng.
- Google chỉ nhận khi `email_verified` là true. Khớp tài khoản theo email.

```sql
create table login_tokens (token_hash text primary key, email text not null, next text not null, expires_at timestamptz not null, created_at timestamptz not null default now());
create table sessions (token_hash text primary key, user_id uuid not null references users on delete cascade, last_used_at timestamptz not null default now(), created_at timestamptz not null default now());
```

### Project và thành viên

| Endpoint | Body | Kết quả |
|---|---|---|
| `GET /api/projects` | | `Project[]`, `updatedAt` giảm dần |
| `POST /api/projects` | `{name, description?}` | 201 `Project` |
| `GET /api/projects/{id}` | | `Project` |
| `PATCH /api/projects/{id}` | `{name?, description?}` | `Project` |
| `DELETE /api/projects/{id}` | `{confirmName}` | 204; tên sai thì 400 |
| `GET /api/projects/{id}/members` | | `Member[]` |
| `PATCH /api/projects/{id}/members/{userId}` | `{role}` | `Member` |
| `DELETE /api/projects/{id}/members/{userId}` | | 204 |
| `PATCH /api/projects/{id}/notifications` | `{emailEnabled}` | 204 |

`projects.updated_at` được cập nhật khi sửa project, upload hoặc xoá tài liệu, và khi có comment mới.

### Lời mời

| Endpoint | Body | Kết quả |
|---|---|---|
| `GET /api/projects/{id}/invitations` | | `Invitation[]`, chưa được nhận, gồm cả hết hạn |
| `POST /api/projects/{id}/invitations` | `{emails: string[], role}` | `{results: {email, status}[]}`, status: `sent`, `invalid`, `already_member`, `send_failed`. Tổng thời gian gửi email là 40 giây; hết hạn thì các email còn lại là `send_failed`, vẫn 200 |
| `POST /api/invitations/{id}/resend` | | `Invitation`; gửi lỗi vẫn 200 với `sendFailed: true` |
| `DELETE /api/invitations/{id}` | | 204 |
| `POST /api/invitations/preview` | `{token}` | xem dưới, **không cần đăng nhập** |
| `POST /api/invitations/accept` | `{token}` | `{projectId}` |

`preview` trả một trong các dạng sau, token không dùng được thì 410:

```ts
| { status: "login_required"; email: string }
| { status: "wrong_email"; maskedEmail: string }
| { status: "ready"; projectName: string; inviterName: string | null; role: Role }
| { status: "already_member"; projectId: string }   // cả khi token đã dùng hoặc hết hạn
```

Email trùng nhau trong một lần mời được gộp lại. Người đã là thành viên mà nhận lời mời thì giữ vai trò hiện tại.

### Tài liệu

| Endpoint | Body | Kết quả |
|---|---|---|
| `GET /api/projects/{id}/documents` | | `Doc[]`, `updatedAt` giảm dần |
| `POST /api/projects/{id}/documents` | multipart, field `file` | 201 `{document: Doc, warnings: Warning[]}` |
| `GET /api/documents/{id}` | | `Doc & {versions: Version[]}`, mới nhất trước |
| `PATCH /api/documents/{id}` | `{title}` | `Doc` |
| `DELETE /api/documents/{id}` | | 204 |
| `POST /api/documents/{id}/versions` | multipart, field `file` | 201 `{version: Version, warnings: Warning[]}` |
| `GET /api/versions/{id}/render` | | HTML |
| `GET /api/versions/{id}/download` | | `attachment`, `application/octet-stream`, tên file theo RFC 5987 |

- Kiểm tra khi upload: đuôi file, dung lượng, UTF-8 hợp lệ, không có ký tự NUL (PostgreSQL không lưu được), có nội dung. Bỏ BOM, đổi `\r\n` và `\r` thành `\n`, chuẩn hoá NFC.
- Tiêu đề dài hơn 200 ký tự thì cắt. Version mới không đổi tiêu đề.
- ID heading của Markdown: chữ thường, giữ chữ Unicode (tiếng Việt) và số, khoảng trắng thành `-`, trùng thì thêm `-1`, `-2`.

### Comment

| Endpoint | Body | Kết quả |
|---|---|---|
| `GET /api/documents/{id}/threads` | | `{latestVersion: number, threads: Thread[]}`, ETag và 304 |
| `POST /api/documents/{id}/threads` | `{id, commentId, versionId, anchor, body, mentionIds}` | 201 `Thread` |
| `PATCH /api/threads/{id}` | `{resolved}` | `Thread` |
| `POST /api/threads/{id}/comments` | `{id, body, mentionIds}` | 201 `Comment` |
| `PATCH /api/comments/{id}` | `{body, mentionIds}` | `Comment` |
| `DELETE /api/comments/{id}` | | 204 |

- Client tạo UUID. Gửi lại cùng ID, cùng tác giả, cùng thread hoặc tài liệu: trả bản đã có với 200, không gửi lại email. ID đã bị dùng ở nơi khác: 409 `CONFLICT`.
- `body` được trim, dài 1–5.000 ký tự (Unicode code point).
- Anchor: `exact` 1–2.000 đơn vị UTF-16 và không chỉ có khoảng trắng; `prefix`, `suffix` tối đa 64; `end - start` bằng độ dài UTF-16 của `exact`; không có NUL.
- `mentionIds` của người không còn trong project bị bỏ qua.
- Comment đã xoá không sửa được (404). Thread không còn comment nào chưa xoá thì bị xoá khỏi database.
- Trả lời thread đã resolve thì mở lại trong cùng transaction.
- Email thông báo gửi nền sau khi commit. Lỗi chỉ ghi log. Tắt server thì chờ email đang gửi.
- Link trong email: `<APP_ORIGIN>/p/{projectId}/d/{docId}?thread={threadId}`.

## 6. Render

Response của `/render` luôn có: CSP theo SPEC mục 6.3, `Cache-Control: private, no-cache`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, ETag từ version ID và hash của (viewer.js, theme.css, hằng số phiên bản renderer, `APP_ORIGIN`). Kiểm tra quyền trước khi trả 304. Lỗi của `/render` là JSON như thường lệ.

```html
<!-- viewer luôn là con đầu tiên của <head>, chạy trước script của tài liệu -->
<script data-marko-ui data-app-origin="http://localhost:5173">/* viewer.js, nguyên văn */</script>
```

- Hash CSP tính trên đúng nội dung chèn vào. `viewer.js` không được chứa `</script`.
- **Markdown:** `<html lang="vi"><head>viewer, theme</head><body><main data-marko-root>…</main></body>`. Raw HTML trong Markdown được giữ rồi sanitize; `style`, `svg`, `script`, `iframe`, `form` bị bỏ.
- **HTML:** chèn vào `<head>` gốc. Gốc văn bản là `document.body`. Không có `<style>`, `<link rel=stylesheet>`, thuộc tính `style` và script ngoài nào thì chèn thêm theme.

## 7. Viewer

`anchor.ts` là hàm thuần, không đụng tới message:

```ts
collectText(root: Element): { text: string; nodes: { node: Text; start: number }[] }
createAnchor(text: string, start: number, end: number): Anchor | null
resolveAnchor(text: string, anchor: Anchor): { start: number; end: number } | null
rangeToOffsets(index, range: Range): { start: number; end: number } | null
offsetsToRange(index, start: number, end: number): Range | null
```

- `collectText` bỏ text trong `script`, `style`, `noscript`, `template` và `[data-marko-ui]`. Không thêm dấu phân cách giữa các khối.
- `prefix` và `suffix` không được cắt đôi surrogate pair. JSON của Go sẽ biến nửa ký tự thành `U+FFFD` và làm sai so khớp.
- `resolveAnchor` theo đúng thuật toán ở SPEC mục 6.4.

```ts
// iframe -> cha
| { type: "marko:ready"; headings: { id: string; level: 1|2|3; text: string }[] }   // gửi lại khi heading đổi
| { type: "marko:selection"; selection: { anchor: Anchor; rect: Rect } | null }     // toạ độ viewport của iframe
| { type: "marko:anchors-resolved"; results: { id: string; start: number | null }[] }  // null = orphan
| { type: "marko:thread-click"; id: string }
| { type: "marko:thread-hidden"; id: string }        // có vị trí nhưng đang bị ẩn
| { type: "marko:active-heading"; id: string | null }
| { type: "marko:comment-shortcut" }
// cha -> iframe
| { type: "marko:set-anchors"; anchors: { id: string; anchor: Anchor }[]; activeId: string | null }
| { type: "marko:focus-thread"; id: string }
| { type: "marko:scroll-to-heading"; id: string }
```

- Cha gửi với `targetOrigin` là `"*"` (iframe có origin rỗng) và chỉ gửi vào `contentWindow` của iframe đó. Iframe gửi với `targetOrigin` là `data-app-origin`.
- Cha chỉ gửi anchor của thread đang mở cộng với bản nháp (`id: "draft"`), sau khi nhận `ready`. Thread đã resolve không cần tô nền.
- Cha giới hạn: tối đa 500 heading, text cắt ở 200 ký tự, anchor kiểm tra như server.
- Viewer tìm lại anchor khi DOM đổi (MutationObserver, debounce 300 ms, bỏ qua `[data-marko-ui]`), chỉ gửi khi kết quả đổi.
- Viewer còn làm: gán ID cho heading H1–H3 chưa có, nút copy ở code block, khung thay thế ảnh lỗi, bọc bảng rộng (chỉ Markdown), mở link ngoài ở tab mới với `noopener`, chặn link tương đối, thay `localStorage` và `sessionStorage` bằng bản trong bộ nhớ.
- Mọi phần tử viewer thêm vào phải có `data-marko-ui`.
