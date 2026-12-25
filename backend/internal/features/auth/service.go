package auth

import (
	"context"
	"log/slog"
	"slices"
	"strings"
	"sync/atomic"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"

	"github.com/coreos/go-oidc/v3/oidc"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"marko/internal/features/document"
	"marko/internal/features/invitation"
	"marko/internal/features/member"
	"marko/internal/features/project"
	"marko/internal/platform/bg"
	"marko/internal/platform/config"
	"marko/internal/platform/db"
	"marko/internal/platform/httpx"
	"marko/internal/platform/mail"
	"marko/internal/platform/ratelimit"
	"marko/internal/platform/token"
)

const (
	loginTokenTTL = 15 * time.Minute
	sessionTTL    = 30 * 24 * time.Hour
	renewAfter    = time.Hour
)

type Service struct {
	pool    *pgxpool.Pool
	repo    Repository
	cfg     config.Config
	mailer  mail.Mailer
	bg      *bg.Runner
	limiter *ratelimit.Limiter
	google  atomic.Pointer[oidc.Provider]

	members  *member.Service
	projects *project.Service
	invites  *invitation.Service
	docs     *document.Service
}

func NewService(pool *pgxpool.Pool, cfg config.Config, mailer mail.Mailer, runner *bg.Runner, lim *ratelimit.Limiter,
	members *member.Service, projects *project.Service, invites *invitation.Service, docs *document.Service) *Service {
	return &Service{pool: pool, cfg: cfg, mailer: mailer, bg: runner, limiter: lim, members: members, projects: projects, invites: invites, docs: docs}
}

// SafeNext chỉ nhận đường dẫn nội bộ: một "/" đầu, không có "//", "\" hay ký tự điều khiển.
func SafeNext(next string) string {
	if next == "" || len(next) > 2000 || next[0] != '/' || strings.Contains(next, "//") || strings.Contains(next, `\`) {
		return "/"
	}
	for _, r := range next {
		if r < 0x20 || r == 0x7f {
			return "/"
		}
	}
	return next
}

func cleanName(s string) (string, error) {
	s = strings.TrimSpace(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return -1
		}
		return r
	}, s))
	if utf8.RuneCountInString(s) > 100 {
		return "", httpx.Invalid("Tên hiển thị tối đa 100 ký tự.")
	}
	return s, nil
}

// allowLoginIP giới hạn theo IP người dùng (X-Vercel-Forwarded-For) khi có, kèm trần theo IP kết nối
// vì người gọi thẳng backend giả được header đó.
func (s *Service) allowLoginIP(connIP, clientIP string) bool {
	if clientIP == "" {
		return s.limiter.Allow("login-ip:"+connIP, 1, 30, time.Hour)
	}
	const perProxy = 600
	proxy := "login-proxy:" + connIP
	// Lượt đầu cộng 0, chỉ hỏi còn chỗ không: hết trần thì IP giả không tạo thêm bộ đếm trong bộ nhớ.
	// Xét client trước khi trừ trần chung: một người bị chặn không làm cạn lượt của người khác.
	return s.limiter.Allow(proxy, 0, perProxy-1, time.Hour) &&
		s.limiter.Allow("login-client:"+connIP+"|"+clientIP, 1, 30, time.Hour) &&
		s.limiter.Allow(proxy, 1, perProxy, time.Hour)
}

// RequestLink luôn thành công với người gọi dù email có tài khoản hay không.
func (s *Service) RequestLink(ctx context.Context, rawEmail, next, connIP, clientIP string) error {
	email, ok := mail.Normalize(rawEmail)
	if !ok {
		return httpx.Invalid("Email không hợp lệ.")
	}
	if !s.allowLoginIP(connIP, clientIP) || !s.limiter.Allow("login-email:"+email, 1, 5, time.Hour) {
		return httpx.RateLimited()
	}
	raw, hash := token.New()
	if err := s.repo.InsertLoginToken(ctx, s.pool, hash, email, SafeNext(next), time.Now().Add(loginTokenTTL)); err != nil {
		return err
	}
	msg, err := mail.Content{
		Subject:     "Đăng nhập vào Marko",
		Heading:     "Đăng nhập vào Marko",
		Paragraphs:  []string{"Bấm nút bên dưới để đăng nhập. Liên kết có hiệu lực trong 15 phút và chỉ dùng được một lần."},
		ActionLabel: "Mở trang đăng nhập",
		ActionURL:   s.cfg.AppOrigin + "/auth/verify?token=" + raw,
		Footer:      "Nếu bạn không yêu cầu email này, hãy bỏ qua nó.",
	}.Message(email)
	if err != nil {
		return err
	}
	s.bg.Go("login-email", 30*time.Second, func(ctx context.Context) {
		if err := s.mailer.Send(ctx, msg); err != nil {
			slog.Error("gửi email đăng nhập lỗi", "err", err.Error())
		}
	})
	return nil
}

// findOrCreate tìm user theo email, chưa có thì tạo (cần name).
func (s *Service) findOrCreate(ctx context.Context, q db.DBTX, email, name string, avatar *string) (*User, error) {
	u, err := s.repo.UserByEmail(ctx, q, email)
	if err != nil || u != nil {
		return u, err
	}
	if name == "" {
		return nil, httpx.Conflict("NAME_REQUIRED", "Vui lòng nhập tên hiển thị.")
	}
	if err := s.repo.InsertUser(ctx, q, email, name, avatar); err != nil {
		return nil, err
	}
	return s.repo.UserByEmail(ctx, q, email)
}

// Verify đổi link đăng nhập lấy session. Thiếu tên với tài khoản mới thì rollback: token chưa bị dùng.
func (s *Service) Verify(ctx context.Context, rawToken, name string) (u *User, next, session string, err error) {
	if rawToken == "" {
		return nil, "", "", httpx.Gone("LOGIN_LINK_GONE", "Liên kết đăng nhập đã hết hạn hoặc đã được dùng.")
	}
	name, err = cleanName(name)
	if err != nil {
		return nil, "", "", err
	}
	err = db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		email, nx, ok, err := s.repo.ConsumeLoginToken(ctx, tx, token.Hash(rawToken))
		if err != nil {
			return err
		}
		if !ok {
			return httpx.Gone("LOGIN_LINK_GONE", "Liên kết đăng nhập đã hết hạn hoặc đã được dùng.")
		}
		next = nx
		if u, err = s.findOrCreate(ctx, tx, email, name, nil); err != nil {
			return err
		}
		session, err = s.newSession(ctx, tx, u)
		return err
	})
	if err != nil {
		return nil, "", "", err
	}
	return u, next, session, nil
}

func (s *Service) newSession(ctx context.Context, q db.DBTX, u *User) (string, error) {
	raw, hash := token.New()
	return raw, s.repo.InsertSession(ctx, q, hash, u.ID)
}

// Authenticate trả về user của session; refreshed=true khi nên gia hạn cookie.
func (s *Service) Authenticate(ctx context.Context, rawSession string) (u *User, refreshed bool, err error) {
	if rawSession == "" {
		return nil, false, nil
	}
	hash := token.Hash(rawSession)
	u, last, err := s.repo.SessionUser(ctx, s.pool, hash)
	if err != nil || u == nil {
		return nil, false, err
	}
	if time.Since(last) > renewAfter {
		if err := s.repo.TouchSession(ctx, s.pool, hash); err != nil {
			return nil, false, err
		}
		refreshed = true
	}
	return u, refreshed, nil
}

func (s *Service) Logout(ctx context.Context, rawSession string) error {
	if rawSession == "" {
		return nil
	}
	return s.repo.DeleteSession(ctx, s.pool, token.Hash(rawSession))
}

// RunCleanup xoá session và link đăng nhập hết hạn mỗi giờ cho đến khi ctx kết thúc.
func (s *Service) RunCleanup(ctx context.Context) {
	t := time.NewTicker(time.Hour)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			if err := s.repo.Cleanup(ctx, s.pool); err != nil {
				slog.Error("dọn session lỗi", "err", err.Error())
			}
		}
	}
}

// UpdateName đổi tên hiển thị (AUTH-7). Tên cũ trong comment đã gõ không bị sửa.
func (s *Service) UpdateName(ctx context.Context, id uuid.UUID, raw string) (*User, error) {
	name, err := cleanName(raw)
	if err != nil {
		return nil, err
	}
	if name == "" {
		return nil, httpx.Invalid("Tên hiển thị không được để trống.")
	}
	u, err := s.repo.SetName(ctx, s.pool, id, name)
	if err == nil && u == nil {
		err = httpx.Unauthenticated()
	}
	return u, err
}

// Deletion cho xem trước tác động của việc xoá tài khoản (chỉ đọc, không khoá).
func (s *Service) Deletion(ctx context.Context, id uuid.UUID) (AccountDeletion, error) {
	blocking, deleting, err := s.members.SoleAdmin(ctx, s.pool, id)
	return AccountDeletion{Blocking: blocking, Deleting: deleting}, err
}

// DeleteAccount xoá tài khoản (AUTH-6) trong một transaction, theo thứ tự khoá: project (theo id) rồi user.
// deletingIds là danh sách project sẽ bị xoá theo mà người dùng đã thấy cảnh báo; server có thêm project nào khác thì 409.
func (s *Service) DeleteAccount(ctx context.Context, p httpx.Principal, confirmEmail string, deletingIDs []uuid.UUID) error {
	if e, ok := mail.Normalize(confirmEmail); !ok || e != p.Email {
		return httpx.Invalid("Email xác nhận không khớp với tài khoản.")
	}
	return db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		if err := s.members.LockProjectsOf(ctx, tx, p.ID); err != nil {
			return err
		}
		email, ok, err := s.repo.LockUser(ctx, tx, p.ID) // chặn tạo project hoặc nhận lời mời ở tab khác
		if err != nil {
			return err
		}
		if !ok {
			return httpx.Unauthenticated()
		}
		// Câu lệnh riêng sau khi khoá: đọc dữ liệu mới nhất.
		blocking, deleting, err := s.members.SoleAdmin(ctx, tx, p.ID)
		if err != nil {
			return err
		}
		if len(blocking) > 0 {
			names := make([]string, len(blocking))
			for i, b := range blocking {
				names[i] = "\"" + b.Name + "\""
			}
			return httpx.Conflict("LAST_ADMIN", "Bạn là admin duy nhất của "+strings.Join(names, ", ")+". Hãy chuyển quyền admin cho người khác trước khi xoá tài khoản.")
		}
		purge := make([]uuid.UUID, len(deleting))
		for i, d := range deleting {
			if !slices.Contains(deletingIDs, d.ID) {
				return httpx.Conflict("CONFLICT", "Danh sách project bị xoá theo đã thay đổi. Hãy xem lại rồi thử lại.")
			}
			purge[i] = d.ID
		}
		if err := s.projects.Purge(ctx, tx, purge); err != nil {
			return err
		}
		if err := s.invites.DeleteByEmail(ctx, tx, email); err != nil {
			return err
		}
		if err := s.docs.DeleteSharesByEmail(ctx, tx, email); err != nil {
			return err
		}
		if err := s.repo.DeleteLoginTokensByEmail(ctx, tx, email); err != nil {
			return err
		}
		return s.repo.DeleteUser(ctx, tx, p.ID) // session, membership, mention, thông báo cascade; author_id thành null
	})
}
