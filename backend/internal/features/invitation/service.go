package invitation

import (
	"context"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"marko/internal/features/member"
	"marko/internal/platform/config"
	"marko/internal/platform/db"
	"marko/internal/platform/httpx"
	"marko/internal/platform/mail"
	"marko/internal/platform/ratelimit"
	"marko/internal/platform/token"
)

const (
	inviteTTL  = 7 * 24 * time.Hour
	maxInvites = 20
)

// SendBudget là tổng thời gian gửi email của một lần mời; phải dưới app.WriteTimeout (60 giây).
// Là var để test rút ngắn.
var SendBudget = 40 * time.Second

type Service struct {
	pool    *pgxpool.Pool
	repo    Repository
	members *member.Service
	cfg     config.Config
	mailer  mail.Mailer
	limiter *ratelimit.Limiter
}

func NewService(pool *pgxpool.Pool, members *member.Service, cfg config.Config, mailer mail.Mailer, lim *ratelimit.Limiter) *Service {
	return &Service{pool: pool, members: members, cfg: cfg, mailer: mailer, limiter: lim}
}

func goneErr() error {
	return httpx.Gone("INVITE_GONE", "Lời mời đã hết hạn, đã được trả lời hoặc đã bị thu hồi. Hãy liên hệ admin của project.")
}

func (s *Service) send(ctx context.Context, to, projectName, inviter, rawToken string, role member.Role) error {
	roleName := "thành viên"
	if role == member.Admin {
		roleName = "admin"
	}
	who := inviter
	if who == "" {
		who = "Một người dùng Marko"
	}
	msg, err := mail.Content{
		Subject:     who + " mời bạn tham gia project " + projectName + " trên Marko",
		Heading:     "Lời mời tham gia project",
		Paragraphs:  []string{who + " mời bạn tham gia project \"" + projectName + "\" với vai trò " + roleName + ". Lời mời có hiệu lực trong 7 ngày."},
		ActionLabel: "Xem lời mời",
		ActionURL:   s.cfg.AppOrigin + "/invite/" + rawToken,
		Footer:      "Chỉ tài khoản dùng đúng địa chỉ email này mới nhận được lời mời.",
	}.Message(to)
	if err != nil {
		return err
	}
	sctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	return s.mailer.Send(sctx, msg)
}

func (s *Service) List(ctx context.Context, actor, pid uuid.UUID) ([]Invitation, error) {
	if err := s.members.RequireAdmin(ctx, pid, actor); err != nil {
		return nil, err
	}
	return s.repo.ListPending(ctx, s.pool, pid)
}

func (s *Service) Invite(ctx context.Context, actor httpx.Principal, pid uuid.UUID, emails []string, role member.Role) ([]Result, error) {
	if err := s.members.RequireAdmin(ctx, pid, actor.ID); err != nil {
		return nil, err
	}
	if !role.Valid() {
		return nil, httpx.Invalid("Vai trò không hợp lệ.")
	}
	if len(emails) == 0 || len(emails) > maxInvites {
		return nil, httpx.Invalid("Mỗi lần mời từ 1 đến 20 email.")
	}
	if !s.limiter.Allow("invite:"+actor.ID.String(), len(emails), 100, 24*time.Hour) {
		return nil, httpx.RateLimited()
	}
	projectName, err := s.projectName(ctx, pid)
	if err != nil {
		return nil, err
	}
	sendCtx, cancel := context.WithTimeout(ctx, SendBudget)
	defer cancel()

	results := make([]Result, 0, len(emails))
	seen := map[string]bool{}
	for _, raw := range emails {
		email, ok := mail.Normalize(raw)
		if !ok {
			results = append(results, Result{Email: strings.TrimSpace(raw), Status: "invalid"})
			continue
		}
		if seen[email] {
			continue
		}
		seen[email] = true
		already, err := s.repo.IsMemberEmail(ctx, s.pool, pid, email)
		if err != nil {
			return nil, err
		}
		if already {
			results = append(results, Result{Email: email, Status: "already_member"})
			continue
		}
		rawTok, hash := token.New()
		id, err := s.repo.Upsert(ctx, s.pool, pid, email, role, hash, actor.ID, time.Now().Add(inviteTTL))
		if err != nil {
			return nil, err
		}
		status := "sent"
		if err := s.send(sendCtx, email, projectName, actor.Name, rawTok, role); err != nil {
			slog.Error("gửi email mời lỗi", "err", err.Error())
			status = "send_failed"
			if err := s.repo.SetSendFailed(ctx, s.pool, id, true); err != nil {
				return nil, err
			}
		}
		results = append(results, Result{Email: email, Status: status})
	}
	return results, nil
}

func (s *Service) projectName(ctx context.Context, pid uuid.UUID) (string, error) {
	var n string
	err := s.pool.QueryRow(ctx, `select name from projects where id=$1`, pid).Scan(&n)
	return n, err
}

// load tìm lời mời chưa nhận theo id rồi kiểm tra admin của project chứa nó (người ngoài: 404).
func (s *Service) load(ctx context.Context, actor, id uuid.UUID) (*record, error) {
	rec, err := s.repo.ByID(ctx, s.pool, id)
	if err != nil {
		return nil, err
	}
	if rec == nil {
		return nil, httpx.NotFound()
	}
	if err := s.members.RequireAdmin(ctx, rec.ProjectID, actor); err != nil {
		return nil, err
	}
	return rec, nil
}

func (s *Service) Resend(ctx context.Context, actor httpx.Principal, id uuid.UUID) (Invitation, error) {
	rec, err := s.load(ctx, actor.ID, id)
	if err != nil {
		return Invitation{}, err
	}
	if !s.limiter.Allow("invite:"+actor.ID.String(), 1, 100, 24*time.Hour) {
		return Invitation{}, httpx.RateLimited()
	}
	rawTok, hash := token.New()
	if err := s.repo.Reissue(ctx, s.pool, id, hash, actor.ID, time.Now().Add(inviteTTL)); err != nil {
		return Invitation{}, err
	}
	if err := s.send(ctx, rec.Email, rec.ProjectName, actor.Name, rawTok, rec.Role); err != nil {
		slog.Error("gửi lại email mời lỗi", "err", err.Error())
		if err := s.repo.SetSendFailed(ctx, s.pool, id, true); err != nil {
			return Invitation{}, err
		}
	}
	out, err := s.repo.ByID(ctx, s.pool, id)
	if err != nil {
		return Invitation{}, err
	}
	if out == nil {
		return Invitation{}, httpx.NotFound()
	}
	return out.Invitation, nil
}

func (s *Service) Revoke(ctx context.Context, actor, id uuid.UUID) error {
	if _, err := s.load(ctx, actor, id); err != nil {
		return err
	}
	return s.repo.Delete(ctx, s.pool, id)
}

func maskEmail(e string) string {
	at := strings.LastIndexByte(e, '@')
	if at < 1 {
		return "***"
	}
	r := []rune(e[:at])
	return string(r[:1]) + "***" + e[at:]
}

// Preview không cần đăng nhập; p == nil nghĩa là khách.
func (s *Service) Preview(ctx context.Context, rawToken string, p *httpx.Principal) (map[string]any, error) {
	rec, err := s.repo.ByHash(ctx, s.pool, token.Hash(rawToken), false)
	if err != nil {
		return nil, err
	}
	if rec == nil {
		return nil, goneErr()
	}
	// Chỉ đưa thẳng vào project khi lời mời đã đóng. Lời mời còn chờ mà mở bằng tài khoản thành viên khác
	// (thường là chính admin vừa mời) phải báo sai tài khoản, nếu không người mở tưởng đã nhận xong.
	if rec.closed() {
		if p != nil {
			if ok, err := s.members.IsMember(ctx, s.pool, rec.ProjectID, p.ID); err != nil {
				return nil, err
			} else if ok {
				return map[string]any{"status": "already_member", "projectId": rec.ProjectID}, nil
			}
		}
		return nil, goneErr()
	}
	switch {
	case p == nil:
		return map[string]any{"status": "login_required", "email": rec.Email}, nil
	case p.Email != rec.Email:
		return map[string]any{"status": "wrong_email", "maskedEmail": maskEmail(rec.Email)}, nil
	}
	return map[string]any{"status": "ready", "projectName": rec.ProjectName, "inviterName": rec.InviterName, "role": rec.Role}, nil
}

// ListMine liệt kê lời mời đang chờ gửi tới email của người dùng (B08).
func (s *Service) ListMine(ctx context.Context, p httpx.Principal) ([]MyInvitation, error) {
	return s.repo.ListFor(ctx, s.pool, p.Email)
}

// Accept khoá dòng lời mời, kiểm tra hạn và email rồi tạo membership trong một transaction.
func (s *Service) Accept(ctx context.Context, p httpx.Principal, rawToken string) (uuid.UUID, error) {
	return s.accept(ctx, p, s.byToken(ctx, rawToken))
}

// AcceptByID nhận lời mời theo id từ danh sách trong app. Lời mời không có hoặc gửi cho email khác: 404.
func (s *Service) AcceptByID(ctx context.Context, p httpx.Principal, id uuid.UUID) (uuid.UUID, error) {
	return s.accept(ctx, p, s.byID(ctx, id, p.Email))
}

// Decline từ chối lời mời bằng token; DeclineByID bằng id từ danh sách trong app. Từ chối lần nữa vẫn thành công.
func (s *Service) Decline(ctx context.Context, p httpx.Principal, rawToken string) error {
	return s.decline(ctx, p, s.byToken(ctx, rawToken))
}

func (s *Service) DeclineByID(ctx context.Context, p httpx.Principal, id uuid.UUID) error {
	return s.decline(ctx, p, s.byID(ctx, id, p.Email))
}

func (s *Service) byToken(ctx context.Context, rawToken string) finder {
	return func(tx pgx.Tx) (*record, error) { return s.repo.ByHash(ctx, tx, token.Hash(rawToken), true) }
}

func (s *Service) byID(ctx context.Context, id uuid.UUID, email string) finder {
	return func(tx pgx.Tx) (*record, error) {
		rec, err := s.repo.ByIDForEmail(ctx, tx, id, email)
		if rec == nil && err == nil {
			err = httpx.NotFound()
		}
		return rec, err
	}
}

// DeleteByEmail xoá mọi lời mời gửi tới email trong transaction của người gọi (xoá tài khoản).
func (s *Service) DeleteByEmail(ctx context.Context, q db.DBTX, email string) error {
	return s.repo.DeleteByEmail(ctx, q, email)
}

// finder tìm và khoá lời mời trong tx.
type finder func(tx pgx.Tx) (*record, error)

// accept là phần thân dùng chung của Accept và AcceptByID.
func (s *Service) accept(ctx context.Context, p httpx.Principal, find finder) (uuid.UUID, error) {
	var pid uuid.UUID
	err := db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		rec, err := find(tx)
		if err != nil {
			return err
		}
		if rec == nil {
			return goneErr()
		}
		pid = rec.ProjectID
		if rec.closed() {
			// Đã là thành viên thì coi như xong; không thì lời mời vô dụng.
			if ok, err := s.members.IsMember(ctx, tx, pid, p.ID); err != nil {
				return err
			} else if ok {
				return nil
			}
			return goneErr()
		}
		if p.Email != rec.Email {
			return mismatchErr(rec.Email)
		}
		if err := s.members.Add(ctx, tx, pid, p.ID, rec.Role); err != nil {
			return err
		}
		return s.repo.MarkAccepted(ctx, tx, rec.ID)
	})
	return pid, err
}

func mismatchErr(email string) error {
	return httpx.New(403, "EMAIL_MISMATCH", "Lời mời này gửi tới "+maskEmail(email)+". Hãy đăng nhập bằng đúng email đó.")
}

func (s *Service) decline(ctx context.Context, p httpx.Principal, find finder) error {
	return db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		rec, err := find(tx)
		switch {
		case err != nil:
			return err
		case rec == nil:
			return goneErr()
		case p.Email != rec.Email:
			return mismatchErr(rec.Email)
		case rec.Declined:
			return nil
		case rec.closed():
			return goneErr()
		}
		return s.repo.MarkDeclined(ctx, tx, rec.ID)
	})
}
