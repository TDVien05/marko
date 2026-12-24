# Marko: hợp đồng kỹ thuật

Bổ sung cho [SPEC.md](../SPEC.md). Phạm vi hiện tại là các yêu cầu P0.

## 1. Cấu trúc

```text
docker-compose.yml        db (postgres:16-alpine), mailpit, api (golang:1.26, mount source)
Dockerfile                production: build frontend + Go -> một image, một origin
frontend/vercel.json      frontend trên Vercel: chuyển /api sang backend, SPA fallback, header bảo mật
scripts/                  backup.sh, restore-check.sh (sao lưu Postgres, xem README)
backend/                  module "marko"
  cmd/server/main.go      nối dependency, graceful shutdown
  migrations/             *.sql, embed, goose chạy khi khởi động
  internal/platform/      config, db, httpx (router, lỗi, middleware), mail, ratelimit, token
  internal/features/
    auth/ project/ member/ invitation/ document/ comment/ notification/
      controller.go service.go repository.go model.go
    document/render/      markdown.go html.go images.go theme.css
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
| `NOTIFY_DELAY` | `1s` (Compose dev; mặc định của server là `2m`) | thời gian gộp email thông báo, `time.ParseDuration`; dưới `1s` thì server không khởi động |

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
type ProjectRef = { id: string; name: string }
type AccountDeletion = { blocking: ProjectRef[]; deleting: ProjectRef[] }
type MyInvitation = { id: string; projectName: string; inviterName: string | null; role: Role; expiresAt: string }
type NotificationKind = "mention" | "reply" | "thread" | "version"
type Notification = {
  id: string; kind: NotificationKind
  projectId: string; projectName: string; documentId: string; documentTitle: string
  threadId: string | null        // null khi kind = "version"
  versionNumber: number | null   // chỉ có khi kind = "version"
  actor: Person | null           // null: tài khoản đã xoá
  excerpt: string                // 200 ký tự đầu của comment, "" với version
  createdAt: string; read: boolean
}
type NotificationList = { unread: number; items: Notification[] }  // tối đa 50, mới nhất trước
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
type Warning = {
  code: "RELATIVE_IMAGES" | "DUPLICATE_IMAGES" | "RELATIVE_ASSETS" | "SCRIPTS_REMOVED"
  count: number
  names?: string[]   // chỉ hai mã ảnh: tên file cuối, giữ hoa thường, tối đa 50
}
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
| `PATCH /api/auth/me` | `{name}` | 200 `User`. Rỗng sau khi trim hoặc quá 100 ký tự: 400 |
| `GET /api/auth/me/deletion` | | 200 `AccountDeletion` |
| `DELETE /api/auth/me` | `{confirmEmail, deletingIds: string[]}` | 204 và xoá cookie. Email sai: 400. Còn `blocking`: 409 `LAST_ADMIN`, message có tên project. `deleting` ở server có project ngoài `deletingIds`: 409 `CONFLICT` |
| `POST /api/auth/magic-link` | `{email, next?}` | 204, luôn giống nhau dù email có tài khoản hay không |
| `POST /api/auth/verify` | `{token, name?}` | `{user, next}` và cookie. Chưa có tài khoản mà thiếu `name`: 409 `NAME_REQUIRED`, token **chưa** bị dùng |
| `POST /api/auth/logout` | | 204 |
| `GET /api/auth/google?next=` | | redirect, dùng state, nonce, PKCE; lỗi về `/login?error=google`, kèm `&next=` nếu có |
| `GET /api/auth/google/callback` | | redirect về `next`; lỗi về `/login?error=google`, kèm `&next=` nếu có |

- Link trong email: `<APP_ORIGIN>/auth/verify?token=...`. Trang này có nút "Đăng nhập", không tự gửi, vì bộ quét email có thể mở link.
- `next` phải là đường dẫn nội bộ: bắt đầu bằng một `/`, không có `//`, `\` hay ký tự điều khiển. Sai thì dùng `/`.
- Token và session ngẫu nhiên 256 bit, chỉ lưu SHA-256. Session gia hạn khi `last_used_at` cũ hơn 1 giờ, hết hạn sau 30 ngày không dùng.
- Google chỉ nhận khi `email_verified` là true. Khớp tài khoản theo email.
- Đăng nhập Google chỉ dùng tên Google khi tạo tài khoản mới, sau đó chỉ cập nhật avatar, nên không ghi đè tên người dùng đã đổi.
- `confirmEmail` so sánh sau `mail.Normalize`. `blocking` là project mà mình là admin duy nhất và còn thành viên khác; `deleting` là project chỉ có mình, bị xoá theo.
- Xoá tài khoản chạy trong một transaction, đúng thứ tự: khoá các project của mình (theo id), khoá dòng `users`, tính `blocking`/`deleting` bằng câu lệnh riêng sau khi khoá, kiểm tra, xoá `deleting`, xoá mọi lời mời gửi tới email đó (kể cả đã nhận) và `login_tokens` của email, rồi xoá `users`. Session, membership, mention và thông báo xoá theo (cascade); `author_id` của comment và các cột `created_by`, `uploaded_by` thành null nên giao diện hiện "Người dùng đã xoá".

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

`projects.updated_at` được cập nhật khi sửa project, upload hoặc xoá tài liệu, và khi thêm, sửa hoặc xoá comment.

### Lời mời

| Endpoint | Body | Kết quả |
|---|---|---|
| `GET /api/projects/{id}/invitations` | | `Invitation[]`, chưa được nhận, gồm cả hết hạn |
| `POST /api/projects/{id}/invitations` | `{emails: string[], role}` | `{results: {email, status}[]}`, status: `sent`, `invalid`, `already_member`, `send_failed`. Tổng thời gian gửi email là 40 giây; hết hạn thì các email còn lại là `send_failed`, vẫn 200 |
| `POST /api/invitations/{id}/resend` | | `Invitation`; gửi lỗi vẫn 200 với `sendFailed: true` |
| `DELETE /api/invitations/{id}` | | 204 |
| `POST /api/invitations/preview` | `{token}` | xem dưới, **không cần đăng nhập** |
| `POST /api/invitations/accept` | `{token}` | `{projectId}` |
| `GET /api/invitations` | | `MyInvitation[]`: còn hạn, chưa nhận, gửi tới đúng email của người đang đăng nhập |
| `POST /api/invitations/{id}/accept` | | 200 `{projectId}`. Không có hoặc gửi tới email khác: 404. Hết hạn: 410 `INVITE_GONE`. Đã nhận mà vẫn là thành viên: 200 |

`preview` trả một trong các dạng sau, token không dùng được thì 410:

```ts
| { status: "login_required"; email: string }
| { status: "wrong_email"; maskedEmail: string }
| { status: "ready"; projectName: string; inviterName: string | null; role: Role }
| { status: "already_member"; projectId: string }   // cả khi token đã dùng hoặc hết hạn
```

Nhận bằng token và nhận bằng `id` dùng chung một hàm: khoá dòng lời mời (`for update`), kiểm tra hạn và email rồi thêm membership.

Email trùng nhau trong một lần mời được gộp lại. Người đã là thành viên mà nhận lời mời thì giữ vai trò hiện tại.

### Thông báo (hộp thông báo trong app)

| Endpoint | Body | Kết quả |
|---|---|---|
| `GET /api/notifications` | | 200 `NotificationList` |
| `POST /api/notifications/read` | `{ids: string[]}` (1–50) **hoặc** `{upTo: string}` | 204. Thiếu cả hai, có cả hai, hoặc quá 50 ID: 400. ID của người khác bị bỏ qua |

- `upTo` là nguyên văn `items[0].createdAt` (không chuyển qua `Date`, vì sẽ mất micro giây); chỉ đánh dấu các thông báo có `createdAt <= upTo`.
- Mỗi người có tối đa một dòng cho một comment (`unique (comment_id, user_id)`). Thông báo ghi **trong transaction** của comment hoặc version, nên lỗi ghi thì rollback cả comment.
- Người nhận là thành viên hiện tại, khác người thực hiện. `mention`: được @mention (kể cả khi sửa comment để nhắc thêm người; dòng cũ của người đó thành chưa đọc và chưa gửi email). `reply`: tác giả khác còn sống trong thread. `thread`: người từng upload version của tài liệu. `version`: mọi tác giả comment còn sống trong tài liệu, trừ người upload; chỉ ghi khi upload version mới, không ghi khi tạo tài liệu.
- Mọi truy vấn đọc join `memberships` của chính người nhận và lọc `comments.deleted_at is null` (xoá mềm không cascade). Rời project hoặc comment bị xoá thì biến mất khỏi danh sách và `unread`; được mời lại thì thông báo cũ hiện lại.
- Thông báo quá 90 ngày bị xoá (lúc khởi động, rồi mỗi giờ).

```sql
create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  document_id uuid not null references documents on delete cascade,
  comment_id uuid references comments on delete cascade,
  version_id uuid references document_versions on delete cascade,
  kind text not null check (kind in ('mention', 'reply', 'thread', 'version')),
  created_at timestamptz not null default now(), read_at timestamptz,
  email_done_at timestamptz, email_after timestamptz not null default now(), email_tries smallint not null default 0,
  check (num_nonnulls(comment_id, version_id) = 1), unique (comment_id, user_id)
);
```

### Tài liệu

| Endpoint | Body | Kết quả |
|---|---|---|
| `GET /api/projects/{id}/documents` | | `Doc[]`, `updatedAt` giảm dần |
| `POST /api/projects/{id}/documents` | multipart, field `file` | 201 `{document: Doc, warnings: Warning[]}` |
| `GET /api/documents/{id}` | | `Doc & {versions: Version[]}`, mới nhất trước |
| `PATCH /api/documents/{id}` | `{title}` | `Doc` |
| `DELETE /api/documents/{id}` | | 204 |
| `POST /api/documents/{id}/versions` | multipart, field `file` | 201 `{version: Version, warnings: Warning[]}` |
| `POST /api/documents/{id}/images` | multipart, field `file`, một ảnh | 200 `{warnings: Warning[]}`: cảnh báo còn lại của version mới nhất. Chỉ admin |
| `GET /api/documents/{id}/warnings` | | 200 `{warnings: Warning[]}`. Chỉ admin |
| `GET /api/versions/{id}/render` | | HTML |
| `GET /api/versions/{id}/download` | | `attachment`, `application/octet-stream`, tên file theo RFC 5987 |

- Kiểm tra khi upload: đuôi file, dung lượng, UTF-8 hợp lệ, không có ký tự NUL (PostgreSQL không lưu được), có nội dung. Bỏ BOM, đổi `\r\n` và `\r` thành `\n`, chuẩn hoá NFC.
- `RELATIVE_IMAGES` đếm số **file khác nhau** còn thiếu. `POST .../versions` không tính ảnh đã có từ version trước là thiếu. `DUPLICATE_IMAGES`: hai đường dẫn khác thư mục cùng tên file, không nhúng ảnh nào trong nhóm.
- Ảnh khớp theo khoá = tên file cuối, NFC, chữ thường (`imageKey`: cắt từ `?` hoặc `#`, giải mã `%`, `\` thành `/`, `path.Clean`). Ảnh gắn vào version mới nhất; ảnh hiệu lực của version N là bản có `version_number` lớn nhất không vượt N cho mỗi tên.
- Lỗi của `POST .../images`: 415 `UNSUPPORTED_FILE` (không phải PNG, JPEG, GIF, WebP, xét theo nội dung), 413 `FILE_TOO_LARGE` (ảnh quá 2 MB hoặc tổng ảnh đang dùng quá 7 MB), 400 `INVALID_INPUT` (tài liệu không dùng ảnh tên này, tên trùng thư mục, hoặc quá 50 ảnh), 429 (200 ảnh mỗi giờ mỗi người, khoá `image:<actor>`, tách khỏi giới hạn upload tài liệu). Thêm ảnh khoá theo thứ tự như upload version (`projects.Touch` rồi `LockDoc`) và không đổi version hay `updated_at` của tài liệu.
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
- Thông báo trong app ghi cùng transaction với comment (xem mục Thông báo). Email gửi riêng, theo cơ chế bên dưới.
- Link trong email: `<APP_ORIGIN>/p/{projectId}/d/{docId}?thread={threadId}` (version mới: `?v={number}`).

### Gửi email thông báo

- Email gộp theo nhóm `(user_id, document_id)` còn `email_done_at is null`. Nhóm đến hạn khi `max(email_after) <= now() - NOTIFY_DELAY` hoặc `min(email_after) <= now() - 5*NOTIFY_DELAY`.
- Nhận việc trước, gửi sau: `update ... set email_done_at=now(), email_tries=email_tries+1 where ... and email_done_at is null returning id`, rồi mới gửi. Không giữ transaction lúc gọi SMTP và không gửi trùng, kể cả khi hai bản chạy chồng nhau lúc deploy. Đổi lại, process chết cứng giữa lúc gửi thì mất email của nhóm đó; thông báo trong hộp vẫn còn.
- Nội dung đọc lại sau khi nhận việc, chỉ lấy dòng chưa đọc, người nhận còn bật email (`memberships.email_enabled`), còn là thành viên và comment chưa xoá; không còn gì thì không gửi. Một mục: email như một comment (tiêu đề, đoạn trích, nội dung, link). Nhiều mục: tiêu đề `N thông báo mới trong "Tài liệu"`, mỗi mục có link riêng, tối đa 20 mục rồi ghi "và N thông báo khác".
- Gửi lỗi và `email_tries < 5`: trả lại hàng chờ với `email_after = now() + NOTIFY_DELAY * 2^email_tries`. Đủ 5 lần thì bỏ, chỉ ghi log số lượng, không kèm nội dung. Việc trả lại chạy với `context.WithoutCancel`.
- `Run` gửi mỗi `NOTIFY_DELAY/2` và dọn thông báo cũ lúc khởi động rồi mỗi giờ; chỉ chạy khi `NotifyDelay > 0`. `Flush` (gọi trong `App.Close` khi tắt server) gửi mọi nhóm đang chờ, bỏ qua thời gian chờ, mỗi nhóm thử một lần. Một mutex bao lượt gửi nên `Flush` chờ lượt đang chạy.

### Thứ tự khoá

Project trước mọi khoá khác. `projects.Touch` là câu lệnh **đầu tiên** của transaction trong `CreateThread`, `Reply`, `comment.Edit`, `comment.Delete`, `AddVersion`, `document.Create` và `document.Delete`; xoá tài khoản khoá các project của người dùng trước (theo id), rồi mới khoá `users`. Người được nhắc cũng được lọc **sau** khoá này, nên ai vừa bị xoá thì chỉ mất lượt nhắc, comment vẫn được lưu. Hệ quả: gửi lại comment cùng ID cũng cập nhật `projects.updated_at`. Nhận lời mời đúng lúc người mời hoặc người nhận xoá tài khoản vẫn có thể deadlock; PostgreSQL huỷ một bên, trả 500, thử lại được, không hỏng dữ liệu.

## 6. Render

Response của `/render` luôn có: CSP theo SPEC mục 6.3, `Cache-Control: private, no-cache`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, ETag từ version ID và hash của (viewer.js, theme.css, hằng số phiên bản renderer, `APP_ORIGIN`), thêm 8 byte đầu SHA-256 của các cặp (tên, id) ảnh đang dùng nếu có (`"<versionId>-<salt>[-<hash ảnh>]"`). Kiểm tra quyền trước khi trả 304. Lỗi của `/render` là JSON như thường lệ.

```html
<!-- viewer luôn là con đầu tiên của <head>, chạy trước script của tài liệu -->
<script data-marko-ui data-app-origin="http://localhost:5173">/* viewer.js, nguyên văn */</script>
```

- Ảnh cục bộ nhúng **sau** sanitize bằng cách viết lại riêng thẻ `<img>` (Markdown: tokenizer, các token khác giữ nguyên từng byte; HTML: sửa `src` trên cây, bỏ `srcset` và `sizes`). `src` là `data:` với loại ảnh lấy từ database; CSP không đổi. Tổng URI nhúng tối đa 10 MB mỗi trang, tính theo từng lần xuất hiện. Tải về vẫn là file gốc, không kèm ảnh.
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
- `resolveAnchor` theo đúng thuật toán ở SPEC mục 6.4 (gồm tìm gần đúng). Viewer giữ cache kết quả theo anchor và chỉ xoá khi text tài liệu đổi. Các message dưới đây không đổi.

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
