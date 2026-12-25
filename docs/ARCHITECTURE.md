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
    document/gate.go      hàng đợi và lượt render (mỗi người một lượt, chung cho upload và đọc; khách có hàng riêng)
    document/sharing.go   Access (nơi duy nhất quyết định quyền trên tài liệu), mời đích danh, link, người nhắc được
    document/preview.go   bản xem trước, giữ trong bộ nhớ
    document/render/      markdown.go html.go edit.go images.go isolate.go theme.css
    document/viewer/      viewer.js (build từ frontend), embed.go
frontend/
  src/app/                router, providers, layout
  src/components/ui/      shadcn/ui
  src/lib/                api client, tiện ích
  src/features/
    auth/ projects/ members/ invitations/ documents/ reader/ comments/
    editor/               trình sửa Markdown và HTML, chỉ tải ở route /edit. lib/ tách khối, ghép lại, lọc khối HTML, nháp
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
- Lỗi: `{"error":{"code":"...","message":"tiếng Việt"}}`. Mã: `INVALID_INPUT` 400, `UNAUTHENTICATED` 401, `FORBIDDEN` 403, `EMAIL_MISMATCH` 403, `ORIGIN_MISMATCH` 403, `NOT_FOUND` 404, `LAST_ADMIN` `FORMAT_MISMATCH` `NAME_REQUIRED` `VERSION_CONFLICT` `CONFLICT` 409, `INVITE_GONE` `LOGIN_LINK_GONE` 410, `FILE_TOO_LARGE` 413, `UNSUPPORTED_FILE` 415, `EMPTY_DOCUMENT` 400, `RATE_LIMITED` 429, `INTERNAL` 500. Thêm: `DOCUMENT_TOO_COMPLEX` 400 (render quá hạn, quá bộ nhớ hoặc HTML lồng quá 512 cấp), `BUSY` 503 (hàng render chung đầy quá 20 giây), `CONFLICT` 409 cũng dùng khi thêm ảnh đúng lúc có version mới.
- ID sai định dạng UUID: 404.
- **Khách** (chưa đăng nhập) chỉ gọi được ba endpoint đọc `GET /api/documents/{id}`, `GET /api/versions/{id}/render`, `GET /api/versions/{id}/download`, và chỉ khi tài liệu có đường liên kết. Ở các endpoint đó mọi lỗi quyền của khách (tài liệu không tồn tại, `restricted`, version cũ, thiếu quyền) là **cùng một** 401 `UNAUTHENTICATED`, để không lộ gì; ID sai định dạng vẫn 404. Mọi endpoint khác, kể cả endpoint chia sẻ, dùng middleware bắt buộc đăng nhập.
- `POST`, `PATCH`, `DELETE` phải có header `Origin` bằng `APP_ORIGIN`.
- Body JSON tối đa 64 KB. Upload tối đa 2 MB nội dung file.
- Thành công không có dữ liệu: 204.
- Log gồm method, route pattern, status, thời gian. Không log path thật, query hay body.
- App và static có header: `Content-Security-Policy: default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; frame-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`. Path bắt đầu bằng `/api/` hoặc `/p/` còn có `X-Robots-Tag: noindex` (tài liệu mở được bằng link không được lập chỉ mục).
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
  projectId: string; projectName: string; documentId: string; documentTitle: string   // projectName "" khi người nhận không là thành viên project
  threadId: string | null        // null khi kind = "version"
  versionNumber: number | null   // chỉ có khi kind = "version"
  actor: Person | null           // null: tài khoản đã xoá
  excerpt: string                // 200 ký tự đầu của comment, hoặc của đề xuất khi không có lời giải thích; "" với version
  createdAt: string; read: boolean
}
type NotificationList = { unread: number; items: Notification[] }  // tối đa 50, mới nhất trước
type Invitation = {
  id: string; email: string; role: Role; invitedBy: Person | null
  expiresAt: string; expired: boolean; sendFailed: boolean; declined: boolean; createdAt: string
}
type Doc = {
  id: string; projectId: string; title: string; format: "markdown" | "html"
  openThreadCount: number; latestVersion: number
  updatedBy: Person | null; updatedAt: string            // của version mới nhất
}
type Version = { id: string; number: number; filename: string; uploadedBy: Person | null; createdAt: string }
type DocRole = "viewer" | "commenter" | "editor" | "owner"
type ShareRole = "viewer" | "commenter" | "editor"
type LinkRole = "restricted" | ShareRole
type DocDetail = Doc & {
  versions: Version[]                          // viewer: đúng một phần tử, bản mới nhất
  role: DocRole                                // vai trò thực: lớn nhất của project, lời mời đích danh, đường liên kết (khách chỉ tối đa viewer)
  canShare: boolean                            // admin project, hoặc được mời đích danh làm editor
  linkRole: LinkRole
  project: { id: string; name: string } | null // null khi người gọi không phải thành viên project
}
// Với role = "viewer" (kể cả khách): openThreadCount 0, updatedBy null, mỗi version uploadedBy null.
type Share = { email: string; role: ShareRole; person: Person | null; sendFailed: boolean; createdAt: string }
type Sharing = {
  linkRole: LinkRole
  members: (Person & { role: "owner" | "commenter" })[]   // thành viên project, KHÔNG có email
  shares: Share[]                                         // createdAt tăng dần
}
type ShareResult = { email: string; status: "sent" | "invalid" | "already_member" | "send_failed" }
type SharedDoc = {
  id: string; projectId: string; title: string; format: "markdown" | "html"
  role: DocRole; sharedBy: Person | null; sharedAt: string; updatedAt: string
}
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
  suggestion: string | null                      // nội dung thay cho anchor.exact, "" là xoá đoạn; null: thread thường
  decision: "accepted" | "rejected" | null       // người và lúc quyết định là resolvedBy, resolvedAt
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
| `GET /api/projects/{id}/invitations` | | `Invitation[]`, chưa được nhận, gồm cả hết hạn và đã từ chối (`declined`) |
| `POST /api/projects/{id}/invitations` | `{emails: string[], role}` | `{results: {email, status}[]}`, status: `sent`, `invalid`, `already_member`, `send_failed`. Tổng thời gian gửi email là 40 giây; hết hạn thì các email còn lại là `send_failed`, vẫn 200 |
| `POST /api/invitations/{id}/resend` | | `Invitation`; gửi lỗi vẫn 200 với `sendFailed: true`. Gửi lại hoặc mời lại thì xoá trạng thái từ chối |
| `DELETE /api/invitations/{id}` | | 204 |
| `POST /api/invitations/preview` | `{token}` | xem dưới, **không cần đăng nhập** |
| `POST /api/invitations/accept` | `{token}` | `{projectId}` |
| `POST /api/invitations/decline` | `{token}` | 204, từ chối lần nữa vẫn 204. Sai email: 403 `EMAIL_MISMATCH`. Hết hạn, đã nhận hoặc bị thu hồi: 410 |
| `POST /api/invitations/{id}/decline` | | Như trên; không có hoặc gửi tới email khác: 404 |
| `GET /api/invitations` | | `MyInvitation[]`: còn hạn, chưa nhận, chưa từ chối, gửi tới đúng email của người đang đăng nhập |
| `POST /api/invitations/{id}/accept` | | 200 `{projectId}`. Không có hoặc gửi tới email khác: 404. Hết hạn: 410 `INVITE_GONE`. Đã nhận mà vẫn là thành viên: 200 |

`preview` trả một trong các dạng sau, token không dùng được thì 410:

```ts
| { status: "login_required"; email: string }
| { status: "wrong_email"; maskedEmail: string }
| { status: "ready"; projectName: string; inviterName: string | null; role: Role }
| { status: "already_member"; projectId: string }   // chỉ khi lời mời đã nhận, đã từ chối hoặc hết hạn
```

Lời mời còn chờ mà mở bằng tài khoản khác luôn là `wrong_email`, kể cả khi tài khoản đó đã là thành viên (thường là chính admin vừa mời).

Nhận bằng token và nhận bằng `id` dùng chung một hàm: khoá dòng lời mời (`for update`), kiểm tra hạn và email rồi thêm membership.

Email trùng nhau trong một lần mời được gộp lại. Người đã là thành viên mà nhận lời mời thì giữ vai trò hiện tại.

### Thông báo (hộp thông báo trong app)

| Endpoint | Body | Kết quả |
|---|---|---|
| `GET /api/notifications` | | 200 `NotificationList` |
| `POST /api/notifications/read` | `{ids: string[]}` (1–50) **hoặc** `{upTo: string}` | 204. Thiếu cả hai, có cả hai, hoặc quá 50 ID: 400. ID của người khác bị bỏ qua |

- `upTo` là nguyên văn `items[0].createdAt` (không chuyển qua `Date`, vì sẽ mất micro giây); chỉ đánh dấu các thông báo có `createdAt <= upTo`.
- Mỗi người có tối đa một dòng cho một comment (`unique (comment_id, user_id)`). Thông báo ghi **trong transaction** của comment hoặc version, nên lỗi ghi thì rollback cả comment.
- Người nhận có vai trò thực từ commenter trở lên trên tài liệu (`document_role(doc, user) >= 2`: thành viên project hoặc được mời đích danh, kể cả người ngoài project), khác người thực hiện. `mention`: được @mention (kể cả khi sửa comment để nhắc thêm người; dòng cũ của người đó thành chưa đọc và chưa gửi email). `reply`: tác giả khác còn sống trong thread. `thread`: người từng upload version của tài liệu, cộng mọi admin nếu thread là đề xuất sửa. `version`: mọi tác giả comment còn sống trong tài liệu, trừ người upload; chỉ ghi khi upload version mới, không ghi khi tạo tài liệu.
- Người nhận còn thông báo `version` chưa đọc của tài liệu thì thông báo đó chuyển sang version mới (đổi `version_id`, `created_at`, giữ trạng thái email) thay vì thêm dòng. Lưu nhiều lần liên tiếp chỉ có một thông báo và tối đa một email cho tới khi đọc.
- Mọi truy vấn đọc lọc `document_role(d.id, n.user_id) >= 2` và `comments.deleted_at is null` (xoá mềm không cascade); `memberships` chỉ còn left join để lấy `email_enabled` (mặc định bật) và tên project. Rời project, bị gỡ quyền mời hoặc comment bị xoá thì biến mất khỏi danh sách, `unread` và email; được mời lại thì thông báo cũ hiện lại. Người ngoài project nhận `projectName` là `""` và email không có tên project.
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
  email_done_at timestamptz, email_claimed_until timestamptz, email_after timestamptz not null default now(), email_tries smallint not null default 0,
  check (num_nonnulls(comment_id, version_id) = 1), unique (comment_id, user_id)
);
```

### Tài liệu

| Endpoint | Body | Kết quả |
|---|---|---|
| `GET /api/projects/{id}/documents` | | `Doc[]`, `updatedAt` giảm dần |
| `POST /api/projects/{id}/documents` | multipart, field `file` | 201 `{document: Doc, warnings: Warning[]}` |
| `GET /api/documents/shared` | | 200 `SharedDoc[]`, `sharedAt` giảm dần: tài liệu mời đích danh tới email của tôi mà tôi **không** là thành viên project. `role` là vai trò thực |
| `GET /api/documents/{id}` | | `DocDetail`, `versions` mới nhất trước. Mở cho khách khi có link (xem mục 3) |
| `PATCH /api/documents/{id}` | `{title}` | `Doc`. Cần editor |
| `DELETE /api/documents/{id}` | | 204. Chỉ owner (admin project) |
| `POST /api/documents/{id}/versions?base=<versionId>` | multipart, field `file` | 201 `{version: Version, warnings: Warning[]}`. `base` tuỳ chọn, xem "Sửa trên web". Cần editor |
| `POST /api/documents/{id}/preview?mode=view\|edit` | multipart, field `file` | 201 `{id: string, warnings: Warning[], regions?: string[]}`. `regions` (chỉ `mode=edit`): các vị trí `đầu:cuối` đã gắn, trang cha chỉ nhận message sửa của các vị trí này. Cần editor |
| `GET /api/previews/{id}/render` | | HTML. Chỉ người tạo, khi còn là editor (mất quyền thì 403); bản của người khác hoặc đã hết hạn: 404 |
| `POST /api/documents/{id}/images` | multipart, field `file`, một ảnh | 200 `{warnings: Warning[]}`: cảnh báo còn lại của version mới nhất. Cần editor |
| `GET /api/documents/{id}/warnings` | | 200 `{warnings: Warning[]}`. Cần editor |
| `GET /api/versions/{id}/render` | | HTML. Viewer và khách chỉ mở được version mới nhất (version cũ: 404, khách 401). Ảnh Markdown được nhúng có thêm `data-marko-img="<khoá ảnh>"` (khoá của `imageKey`; sanitizer không cho `data-*` nên file không giả được) |
| `GET /api/versions/{id}/download` | | `attachment`, `application/octet-stream`, tên file theo RFC 5987. Cùng quyền với `/render` |

- Kiểm tra khi upload: đuôi file, dung lượng, UTF-8 hợp lệ, không có ký tự NUL (PostgreSQL không lưu được), có nội dung. Bỏ BOM, đổi `\r\n` và `\r` thành `\n`, chuẩn hoá NFC.
- `RELATIVE_IMAGES` đếm số **file khác nhau** còn thiếu. `POST .../versions` không tính ảnh đã có từ version trước là thiếu. `DUPLICATE_IMAGES`: hai đường dẫn khác thư mục cùng tên file, không nhúng ảnh nào trong nhóm.
- Ảnh khớp theo khoá = tên file cuối, NFC, chữ thường (`imageKey`: cắt từ `?` hoặc `#`, giải mã `%`, `\` thành `/`, `path.Clean`). Ảnh gắn vào version mới nhất; ảnh hiệu lực của version N là bản có `version_number` lớn nhất không vượt N cho mỗi tên.
- Lỗi của `POST .../images`: 415 `UNSUPPORTED_FILE` (không phải PNG, JPEG, GIF, WebP, xét theo nội dung), 413 `FILE_TOO_LARGE` (ảnh quá 2 MB hoặc tổng ảnh đang dùng quá 7 MB), 400 `INVALID_INPUT` (tài liệu không dùng ảnh tên này, tên trùng thư mục, hoặc quá 50 ảnh), 429 (200 ảnh mỗi giờ mỗi người, khoá `image:<actor>`, tách khỏi giới hạn upload tài liệu). Thêm ảnh render **trước** khi mở transaction (không giữ khoá project lúc render), rồi khoá theo thứ tự như upload version (`projects.Touch` rồi `LockDoc`), kiểm tra số version mới nhất chưa đổi (đổi rồi thì 409 `CONFLICT`, "Tài liệu vừa có version mới. Hãy thử lại.") và không đổi version hay `updated_at` của tài liệu.
- Tiêu đề dài hơn 200 ký tự thì cắt. Version mới không đổi tiêu đề.
- ID heading của Markdown: chữ thường, giữ chữ Unicode (tiếng Việt) và số, khoảng trắng thành `-`, trùng thì thêm `-1`, `-2`.

#### Sửa trên web

- Editor (vai trò thực từ editor) sửa ngay trên trang đọc, không còn route sửa riêng (`/p/{projectId}/d/{docId}/edit` chuyển về trang đọc). Lưu xong người dùng vẫn ở trình sửa và `base` của lần lưu kế là version vừa tạo; mọi endpoint ghi (`versions`, `preview`, `images`, `warnings`, `accept`) cần editor và kiểm tra lại quyền trong transaction sau `projects.Touch`, **trước** `LockDoc` (render có thể mất hàng chục giây, quyền có thể đã bị gỡ trong lúc đó: 404 hoặc 403, không có version mới). Bản nháp ở localStorage không bị ảnh hưởng. Editor qua đường liên kết dùng hạn mức theo tài khoản như admin (upload 60/giờ, ảnh 200/giờ, xem trước 120/giờ, render 2 phút/giờ, comment 30/phút).
- Trình sửa Markdown (`features/editor`) chạy trong trang của app. Nội dung file chỉ vào DOM qua các loại khối đã khai báo trong `lib/extensions.ts`, không bao giờ qua `innerHTML`; HTML thô là khối khoá hiện dạng chữ. Khối không đổi được ghi lại nguyên văn. Nháp ở localStorage khoá `marko:edit:<userId>:<docId>`: `{content, baseVersionId}`.
- Trình sửa HTML (`HtmlEditor`) mở một bản `mode=edit` trong iframe sandbox y như trang đọc. Mỗi khối trong `regions` là một `contenteditable`; viewer chỉ ghi vào DOM qua `execCommand` nên undo và bộ gõ giữ nguyên. Khi gõ, viewer gửi `marko:edit`; cha giữ Map `id → html` và khi lấy nội dung (`applyEdits`, `lib/html.ts`) mới lọc từng khối: chỉ giữ chữ, `b strong i em code u s br`, `a` với `href` an toàn (hoặc đã có trong file), thẻ khác bị bỏ vỏ, script, style, chú thích bị bỏ. Khối lọc ra giống đoạn gốc thì giữ nguyên từng ký tự (kể cả `&nbsp;`, chữ hoa thẻ). Bản sửa ghép lại từ trái sang phải trên vị trí của file gốc nên phần ngoài khối không đổi ký tự nào. Trong `<pre>` Enter được viewer đổi thành `\n` trong bản gửi đi.
- Không message nào từ iframe dẫn tới lưu. Ctrl+S trong iframe chỉ gửi `marko:edit-shortcut` `save`: cha đưa focus tới nút Lưu và nhắc "Bấm Enter để lưu version mới."; bấm Ctrl+S lần nữa (ở trang cha) mới lưu. Đang lưu thì khung iframe `inert`. Iframe tải lại (tài liệu tự chuyển trang) thì cha dựng lại bản sửa từ chữ đang có.
- `base` là version mà người dùng bắt đầu sửa. Có `base` thì sau khi khoá dòng `documents`: nội dung trùng version mới nhất → 200 kèm version đó, không tạo mới, không thông báo (gửi lại sau lỗi mạng cũng vào nhánh này); `base` không phải version mới nhất → 409 `VERSION_CONFLICT`; còn lại → tạo version, 201. Không có `base` (upload file) thì luôn tạo version.
- Xem trước dùng lại `prepare` (cùng kiểm tra, hàng đợi và ngân sách render với upload), có nhúng ảnh thật, không ghi database. Giới hạn 120 lần/giờ mỗi người (khoá `preview:<actor>`). Giữ trong bộ nhớ: mỗi người một bản, 10 phút, tổng 128 MB, đầy thì bỏ bản cũ nhất. Client gặp 404 thì tạo lại. Header như `/versions/{id}/render`, riêng `Cache-Control: no-store` và không có ETag.
- `mode=edit` chỉ cho HTML (Markdown: 400). Mỗi khối chữ sửa được mang `data-marko-e="đầu:cuối"`: vị trí **nội dung** của khối trong file đã chuẩn hoá, tính theo đơn vị UTF-16 nên client cắt thẳng bằng `slice`. Client phải gửi đúng nội dung tải từ `/download` hoặc tự chuẩn hoá NFC, `\n` trước khi gửi, nếu không vị trí sẽ lệch.
- Khối sửa được: chỉ có chữ và `b strong i em code br u s` không thuộc tính, `a` chỉ có `href`. Sau khi parse, độ dài chữ và số thẻ của khối phải khớp với lúc quét, không khớp thì khoá. `data-marko-e` có sẵn trong file bị bỏ. CSP của bản sửa chỉ cho script của Marko (`script-src` là hash).

### Chia sẻ tài liệu

Vai trò trên một tài liệu: `viewer < commenter < editor < owner`; vai trò thực là **lớn nhất** của project (admin: owner, member: commenter), lời mời đích danh (email trùng email tài khoản) và đường liên kết (`link_role`; khách chỉ được tối đa viewer). Tính ở **một** nơi: hàm SQL `document_role(doc, usr)` (0 không quyền, 1 viewer, 2 commenter, 3 editor, 4 owner, null nếu tài liệu không tồn tại; migration `00007_document_sharing.sql`). Nằm trong SQL vì `notification` cũng cần mà không import được `document`. `Service.Access(ctx, q, actor, docID, need)` là hàm Go duy nhất gọi nó: không có vai trò 404, thiếu vai trò 403, khách (`uuid.Nil`) luôn 401. Trong transaction phải truyền `tx` (hàm `stable` đọc theo snapshot của câu lệnh gọi nó, nên gọi lại sau khoá project là thấy thay đổi vừa commit). `canShare` = admin project, hoặc được mời đích danh làm editor; editor nhờ link thì không.

| Endpoint | Body | Kết quả |
|---|---|---|
| `GET /api/documents/{id}/sharing` | | 200 `Sharing`. Cần `canShare` (không thì 403) |
| `POST /api/documents/{id}/shares` | `{"emails": ["an@example.com"], "role": "editor"}` | 200 `{"results": ShareResult[]}` |
| `PATCH /api/documents/{id}/shares` | `{"email": "an@example.com", "role": "viewer"}` | 200 `Share`; email không có trong danh sách: 404 |
| `DELETE /api/documents/{id}/shares` | `{"email": "an@example.com"}` | 204, xoá lần nữa vẫn 204 |
| `PATCH /api/documents/{id}/link` | `{"role": "restricted"}` | 200 `{"linkRole": "restricted"}` |

- Email nằm trong body, không bao giờ trong URL (và không bị log: log chỉ có route pattern). Cả bốn endpoint ghi cần `canShare`; mọi endpoint chia sẻ dùng middleware bắt buộc đăng nhập và `OriginCheck`.
- `POST …/shares`: 1–20 email, `role` là `viewer|commenter|editor`, sai thì 400 `INVALID_INPUT`. Chuẩn hoá bằng `mail.Normalize`, trùng thì gộp; email sai định dạng báo `invalid` kèm chuỗi gốc đã trim. Email đã có trong danh sách thì đổi vai trò và gửi lại email (đây cũng là nút "Gửi lại email"). `already_member`: email là thành viên project và vai trò từ project đã đủ (>= `role` yêu cầu) nên không ghi gì; mời **member** làm `editor` thì được ghi. `sent` không cho biết email có tài khoản hay chưa. Hạn mức `invite:<actor>` 100 email/ngày dùng chung với lời mời project (429 `RATE_LIMITED`). Không thêm mã lỗi mới.
- Transaction ghi chia sẻ (`POST/PATCH/DELETE shares`, `PATCH link`) mở đầu bằng `projects.Touch`, rồi `requireShare(tx)`, rồi mới ghi (editor đích danh được đổi hoặc gỡ cả quyền của chính mình). Email gửi **sau commit**, lần lượt, tổng 40 giây và mỗi email 10 giây (như `invitation.Invite`); lỗi thì kết quả `send_failed` và đặt `document_shares.send_failed = true`, log chỉ có `err`. Nội dung: tiêu đề `<Tên> đã chia sẻ "<Tài liệu>" với bạn`, nút "Mở tài liệu" tới `<APP_ORIGIN>/p/{projectId}/d/{docId}`, chân thư nhắc đăng nhập đúng email này; không nêu tên project.
- `Sharing.members` là thành viên project, **không có email**. `people` và `FilterPeople` (cho `@mention`) dùng cùng một điều kiện: thành viên project hoặc người được mời đích danh đã có tài khoản, mà `document_role >= 2`.
- Xoá ai khỏi project không gỡ quyền mời đích danh của họ ở từng tài liệu. Xoá tài khoản xoá `document_shares` theo email; `invited_by` thành null.

```sql
alter table documents add column link_role text not null default 'restricted'
  check (link_role in ('restricted', 'viewer', 'commenter', 'editor'));
create table document_shares (
  document_id uuid not null references documents on delete cascade,
  email text not null check (email = lower(email)),
  role text not null check (role in ('viewer', 'commenter', 'editor')),
  invited_by uuid references users on delete set null,
  send_failed boolean not null default false, created_at timestamptz not null default now(),
  primary key (document_id, email)
);
```

### Comment

| Endpoint | Body | Kết quả |
|---|---|---|
| `GET /api/documents/{id}/people` | | 200 `Person[]` theo tên: thành viên project và người được mời đích danh **đã có tài khoản** có vai trò thực từ commenter, gồm cả mình. Cần commenter |
| `GET /api/documents/{id}/threads` | | `{latestVersion: number, threads: Thread[]}`, ETag và 304 |
| `POST /api/documents/{id}/threads` | `{id, commentId, versionId, anchor, suggestion?, body, mentionIds}` | 201 `Thread` |
| `PATCH /api/threads/{id}` | `{resolved}` | `Thread` |
| `POST /api/threads/{id}/accept?base=<versionId>` | multipart, field `file`: tài liệu đã áp dụng đề xuất | 201 `{version: Version, warnings: Warning[]}`. Cần editor, `base` bắt buộc |
| `POST /api/threads/{id}/reject` | | 200 `Thread`. Cần editor |
| `POST /api/threads/{id}/comments` | `{id, body, mentionIds}` | 201 `Comment` |
| `PATCH /api/comments/{id}` | `{body, mentionIds}` | `Comment` |
| `DELETE /api/comments/{id}` | | 204 |

- Client tạo UUID. Gửi lại cùng ID, cùng tác giả, cùng thread hoặc tài liệu: trả bản đã có với 200, không gửi lại email. ID đã bị dùng ở nơi khác: 409 `CONFLICT`.
- `body` được trim, dài 1–5.000 ký tự (Unicode code point). Chỉ khi tạo thread có `suggestion` thì `body` được để trống.
- `suggestion`: tối đa 2.000 ký tự, cần `anchor`, khác `anchor.exact`, chuẩn hoá NFC và `\n`, không trim. Không sửa được sau khi gửi.
- `accept` tạo version (cùng quy tắc `base`, giới hạn và lỗi như `versions`) và ghi `decision`, `resolved_*` trong **một** transaction. Server không kiểm tra file có đúng bằng đề xuất hay không, vì admin vốn sửa được mọi thứ. Gửi lại lần đã thành công: 200 kèm version mới nhất.
- Gửi lại `reject` đã thành công: 200. Các trường hợp khác mà thread đã có `decision`: 409 `CONFLICT`. Thread thường: 400.
- Mở lại (bằng `PATCH` hoặc trả lời) thread bị từ chối thì xoá `decision`; thread đã chấp nhận giữ nguyên. Resolve thường không áp dụng đề xuất và không ghi `decision`.
- Xoá comment mở thread mà thread còn trả lời thì `suggestion` và `decision` thành `null`.
- Anchor: `exact` 1–2.000 đơn vị UTF-16 và không chỉ có khoảng trắng; `prefix`, `suffix` tối đa 64; `end - start` bằng độ dài UTF-16 của `exact`; không có NUL.
- `mentionIds` của người không có vai trò từ commenter trên tài liệu (gồm người rời project, viewer, người chỉ có link) bị bỏ qua, lọc bằng `FilterPeople` **sau** khi khoá project.
- Quyền: đọc thread, tạo thread, trả lời, resolve, sửa và xoá comment của mình cần commenter; `accept`, `reject` cần editor; xoá comment của người khác cần owner. Trong transaction của `CreateThread`, `Reply`, `Edit`, `Delete` quyền được kiểm tra lại (`Access(tx, Commenter)`) ngay sau `Touch`.
- Comment đã xoá không sửa được (404). Thread không còn comment nào chưa xoá thì bị xoá khỏi database.
- Trả lời thread đã resolve thì mở lại trong cùng transaction.
- Thông báo trong app ghi cùng transaction với comment (xem mục Thông báo). Email gửi riêng, theo cơ chế bên dưới.
- Link trong email: `<APP_ORIGIN>/p/{projectId}/d/{docId}?thread={threadId}` (version mới: `?v={number}`).

### Gửi email thông báo

- Email gộp theo nhóm `(user_id, document_id)` còn `email_done_at is null`. Nhóm đến hạn khi `max(email_after) <= now() - NOTIFY_DELAY` hoặc `min(email_after) <= now() - 5*NOTIFY_DELAY`.
- Nhận việc trước, gửi sau, có thời hạn: dòng chờ gửi là `email_done_at is null and (email_claimed_until is null or email_claimed_until < now())`. `Claim` đặt `email_claimed_until = now() + 1 phút`, `email_tries + 1` và trả về mốc đó (cũng là dấu nhận của lượt gửi); gửi xong `Done` mới đặt `email_done_at`, chỉ với dòng còn mang đúng mốc. Không giữ transaction lúc gọi SMTP và không gửi trùng khi hai bản chạy chồng nhau lúc deploy. Process bị giết giữa lúc gửi thì hết mốc bản khác gửi lại: email đến muộn tối đa khoảng 1 phút, và trùng tối đa một lần (chỉ khi chết sau lúc nhà cung cấp nhận thư, trước lúc ghi database). `RecordComment` upsert đặt lại `email_claimed_until = null`, nên được mention lại lúc đang gửi vẫn có email mới.
- Hạn 10 giây bao cả đọc nội dung lẫn gửi, ngắn hơn hẳn 1 phút giữ việc. Nội dung đọc lại sau khi nhận việc, chỉ lấy dòng chưa đọc, người nhận còn bật email (`memberships.email_enabled`, mặc định bật với người ngoài project), còn `document_role >= 2` và comment chưa xoá; không còn gì thì không gửi. Người ngoài project: đoạn đầu chỉ có `Tài liệu: X`, chân thư "Bạn nhận email này vì tài liệu được chia sẻ với bạn." (chưa có nút tắt). Một mục: email như một comment (tiêu đề, đoạn trích, nội dung, link). Nhiều mục: tiêu đề `N thông báo mới trong "Tài liệu"`, mỗi mục có link riêng, tối đa 20 mục rồi ghi "và N thông báo khác".
- Gửi lỗi và `email_tries < 5`: `Release` trả lại hàng chờ (bỏ mốc giữ) với `email_after = now() + NOTIFY_DELAY * 2^email_tries`, chỉ với dòng còn mang đúng mốc. Đủ 5 lần thì bỏ, chỉ ghi log số lượng, không kèm nội dung. Việc trả lại chạy với `context.WithoutCancel`.
- `Run` gửi mỗi `NOTIFY_DELAY/2` và dọn thông báo cũ lúc khởi động rồi mỗi giờ; chỉ chạy khi `NotifyDelay > 0`. `Close(ctx)` (gọi trong `App.Close` khi tắt server) chỉ chờ lượt đang gửi dở (một mutex bao lượt gửi), **không xả hàng chờ**: hàng chờ nằm trong database, bản chạy sau gửi tiếp, còn xả ngay trước SIGKILL là lúc dễ gửi trùng nhất. Khi `NotifyDelay == 0` (chỉ trong test) thì vẫn xả hết.

### Thứ tự khoá

Project trước mọi khoá khác (thứ tự: project, documents, threads, comments, users). `projects.Touch` là câu lệnh **đầu tiên** của transaction trong `CreateThread`, `Reply`, `comment.Edit`, `comment.Delete`, `AddVersion` (gồm cả `accept`, khoá tiếp `documents` rồi `threads`), `AddImage`, `document.Create`, `document.Delete` và mọi transaction chia sẻ (`AddShares`, `SetShareRole`, `RemoveShare`, `SetLinkRole`). Ngay sau `Touch` các transaction ghi **kiểm tra lại quyền** bằng `Access(tx, …)` (quyền có thể vừa bị gỡ giữa lúc kiểm tra đầu và lúc ghi; `Rename`, `Resolve`, `Reject` không kiểm tra lại, khoảng hở chỉ vài ms). Xoá tài khoản khoá các project của người dùng trước (theo id) rồi mới khoá `users`; `LockProjectsOf` khoá cả project mà người này **không** là thành viên nhưng có dữ liệu bị cascade hoặc đặt về null (tài liệu họ tạo, lời mời đích danh họ gửi hoặc nhận theo email, version họ upload, thread họ resolve, comment họ viết), nếu không thì xoá tài khoản và trả lời comment cùng lúc có thể deadlock. Người được nhắc cũng được lọc (`FilterPeople`) **sau** khoá này, nên ai vừa bị xoá thì chỉ mất lượt nhắc, comment vẫn được lưu. Hệ quả: gửi lại comment cùng ID cũng cập nhật `projects.updated_at`. Nhận lời mời đúng lúc người mời hoặc người nhận xoá tài khoản vẫn có thể deadlock; PostgreSQL huỷ một bên, trả 500, thử lại được, không hỏng dữ liệu.

## 6. Render

Response của `/render` luôn có: CSP theo SPEC mục 6.3, `Cache-Control: private, no-cache`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, ETag từ version ID và hash của (viewer.js, theme.css, hằng số phiên bản renderer, `APP_ORIGIN`), thêm 8 byte đầu SHA-256 của các cặp (tên, id) ảnh đang dùng nếu có (`"<versionId>-<salt>[-<hash ảnh>]"`). Kiểm tra quyền trước khi trả 304. Lỗi của `/render` là JSON như thường lệ.

- Render chạy trong **tiến trình con** của chính binary (`render/isolate.go`): `init()` thấy `MARKO_RENDER_CHILD=1` thì đọc job gob từ stdin, render, ghi kết quả ra stdout rồi `os.Exit(0)`, nên server, `go run` và binary test đều tự gọi lại được mà không sửa `main.go`. Con chỉ nhận `MARKO_RENDER_CHILD=1` và `GOMAXPROCS=2`, không có `DATABASE_URL` hay khoá API; con hỏi từng ảnh qua `Embed` của cha, tự thoát khi vượt 1 GB hoặc sau 1 phút. `RenderIsolated(ctx, format, content, embed)` là đường duy nhất của code sản phẩm; `Render`/`RenderWith` chạy trong tiến trình chính, chỉ dùng cho test. Con bị giết khi ctx hết hạn hoặc client ngắt; chết bất thường thì chỉ log `format`, số byte và trạng thái thoát.
- Hạn thời gian: `2 giây + 6 µs/byte` khi upload (`prepare`), gấp đôi cho `/render`, `/warnings` và thêm ảnh. Hết hạn, vượt bộ nhớ hoặc trang ra quá 64 MB: 400 `DOCUMENT_TOO_COMPLEX`; HTML lồng quá 512 cấp (`ErrTooDeep`): 400 cùng mã với message riêng. Response lỗi của `/render` xoá `ETag` và `Cache-Control`; version quá hạn khi mở được nhớ 10 phút (bộ nhớ) để lần sau trả 400 ngay.
- `document/gate.go`: mỗi người một lượt, cả server một lượt cho upload và hai lượt cho mở tài liệu, chờ tối đa 20 giây (429 `RATE_LIMITED` nếu lượt trước của chính người đó chưa xong, 503 `BUSY` nếu hàng chung đầy). Ngân sách render 2 phút mỗi người mỗi giờ (khoá `render:<actor>`): giữ trước cả hạn rồi trả lại phần chưa dùng. Hàng đợi và ngân sách nằm trong bộ nhớ nên chỉ đúng với một instance.
- **Khách mở tài liệu công khai** (mỗi lần mở là một tiến trình con): `meter = uuid.NewSHA1(NameSpaceURL, "guest:"+ip)` với `ip` là `X-Vercel-Forwarded-For` (khi `TRUST_PROXY`), rỗng thì IP kết nối; IP không được log hay lưu database. `gate.enter(ctx, user, slots...)` chiếm lần lượt các slot (hỏng giữa chừng thì trả ngược lại): khách chiếm `guests` (sức chứa **1**) rồi `reads`, nên chỉ chiếm tối đa 1 trong 2 lượt đọc, luôn còn một lượt cho người đã đăng nhập và tổng số tiến trình con không tăng; không deadlock vì chỉ khách lấy `guests` và luôn lấy trước `reads`. Ngân sách: mỗi meter 2 phút/giờ (`render:<meter>`) và khoá chung `render-guests` **20 phút/giờ**. Khách hỏi `Allow("render-guests", 0, limit-1)` **trước** `gate.enter` (hết thì 429, nên IP giả không tạo thêm bộ đếm), vào gate rồi mới giữ cả hai khoá và trả phần dư; khoá thứ hai từ chối thì trả lại khoá thứ nhất. Người giả header `X-Vercel-Forwarded-For` chỉ làm cạn ngân sách của khách, không đụng thành viên. `RendererVersion` là `3` (đổi vì thêm `data-marko-img`).
- Tô màu code dừng sau 256 KB code cộng dồn trong một tài liệu (phần sau hiện chữ thường). ID heading Markdown trùng không dò lại từ `-1` (nhớ hậu tố cuối), thứ tự ID không đổi. Thẻ void trong SVG và MathML mà có con (`<svg><link>chữ</link></svg>`) thì con được chuyển ra ngay sau thẻ thay vì làm `html.Render` lỗi.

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
- `resolveAnchor` theo đúng thuật toán ở SPEC mục 6.4 (gồm tìm gần đúng). Bản nguyên văn được cộng 64 điểm khi trọn `prefix` hoặc `suffix` còn nguyên, và `editedPlaces` tìm chỗ cũ đã bị sửa hoặc xoá (giữa 16 ký tự cuối `prefix` và 16 ký tự đầu `suffix`, chỉ nhận khi còn nguyên một phía ngữ cảnh). Chúng cùng các bản nguyên văn là đối thủ của nhau: trùng điểm, hoặc còn đối thủ có ngữ cảnh nguyên vẹn gần `start` cũ hơn bên thắng, hoặc không phía nào còn nguyên mà hơn đối thủ thứ hai dưới 8 điểm thì orphan; bên thắng là chỗ đã sửa thì trả nó (khi giống `exact` từ 0,6 và không còn bản nguyên văn nào còn nguyên một phía ngữ cảnh), là chỗ đã xoá thì orphan, không nhảy sang bản giống hệt. Viewer giữ cache kết quả theo anchor và chỉ xoá khi text tài liệu đổi. Các message dưới đây không đổi.

```ts
// iframe -> cha
| { type: "marko:ready"; headings: { id: string; level: 1|2|3; text: string }[] }   // gửi lại khi heading đổi
| { type: "marko:selection"; selection: { anchor: Anchor; rect: Rect } | null }     // toạ độ viewport của iframe
| { type: "marko:anchors-resolved"; results: { id: string; start: number | null }[] }  // null = orphan
| { type: "marko:thread-click"; id: string }
| { type: "marko:thread-hidden"; id: string }        // có vị trí nhưng đang bị ẩn
| { type: "marko:active-heading"; id: string | null }
| { type: "marko:comment-shortcut" }
| { type: "marko:edit"; id: string; html: string }   // chỉ bản sửa HTML: nội dung khối `id` (= data-marko-e) sau khi sửa
| { type: "marko:edit-state"; state: { bold: boolean | null; italic: boolean | null; link: string | null } | null; undo: boolean; redo: boolean }  // state null: con trỏ ngoài khối; bold/italic null: không dùng được
| { type: "marko:edit-shortcut"; key: "link" | "save" }
// cha -> iframe
| { type: "marko:set-anchors"; anchors: { id: string; anchor: Anchor }[]; activeId: string | null }
| { type: "marko:focus-thread"; id: string }
| { type: "marko:scroll-to-heading"; id: string }
| { type: "marko:edit-command"; command: "bold" | "italic" | "undo" | "redo" | "link"; href: string }  // link + "" = bỏ link
```

- Viewer vào chế độ sửa khi script của chính Marko có thuộc tính `data-marko-edit` (chỉ `mode=edit` thêm; file không giả được vì CSP và `data-marko-e` giả bị bỏ). Chỉ trình sửa HTML truyền `onEdit`, nên bề mặt Xem bỏ qua `marko:edit*` giả mạo. Khi sửa, viewer vẫn gửi `marko:selection`, `marko:thread-click` và `marko:comment-shortcut`; link không mở. Anchor từ bản đang sửa được trang cha tính lại trên chữ render của version đã lưu (`editor/lib/anchors.ts`) trước khi gửi API; không tìm thấy nguyên văn thì không cho comment. `marko:edit` tối đa 4 MB, `href` tối đa 2048 ký tự.
- Cha gửi với `targetOrigin` là `"*"` (iframe có origin rỗng) và chỉ gửi vào `contentWindow` của iframe đó. Iframe gửi với `targetOrigin` là `data-app-origin`.
- Cha chỉ gửi anchor của thread đang mở cộng với bản nháp (`id: "draft"`), sau khi nhận `ready`. Thread đã resolve không cần tô nền.
- Cha giới hạn: tối đa 500 heading, text cắt ở 200 ký tự, anchor kiểm tra như server.
- Viewer tìm lại anchor khi DOM đổi (MutationObserver, debounce 300 ms, bỏ qua `[data-marko-ui]`), chỉ gửi khi kết quả đổi.
- Viewer còn làm: gán ID cho heading H1–H3 chưa có, nút copy ở code block, khung thay thế ảnh lỗi, bọc bảng rộng (chỉ Markdown), mở link ngoài ở tab mới với `noopener`, chặn link tương đối, thay `localStorage` và `sessionStorage` bằng bản trong bộ nhớ.
- Mọi phần tử viewer thêm vào phải có `data-marko-ui`.
