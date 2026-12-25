package document

import (
	"context"
	"log/slog"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"marko/internal/features/member"
	"marko/internal/platform/db"
	"marko/internal/platform/httpx"
	"marko/internal/platform/mail"
)

const (
	maxShareEmails = 20
	shareSendEach  = 10 * time.Second
	shareSendTotal = 40 * time.Second // dưới WriteTimeout (60 giây)
)

var shareRoles = []string{"viewer", "commenter", "editor"} // thứ tự khớp Viewer..Editor trừ 1

// Access là nơi duy nhất quyết định ai được làm gì với một tài liệu. Trong transaction phải truyền tx.
// Không có vai trò: 404. Thiếu vai trò: 403. Khách (uuid.Nil): luôn 401, để không lộ tài liệu có tồn tại hay không.
func (s *Service) Access(ctx context.Context, q db.DBTX, actor, docID uuid.UUID, need Role) (Access, error) {
	a, found, err := s.repo.Access(ctx, q, actor, docID)
	if err != nil {
		return a, err
	}
	switch {
	case actor == uuid.Nil && (!found || a.Role < need):
		return Access{}, httpx.Unauthenticated()
	case !found || a.Role == None:
		return Access{}, httpx.NotFound()
	case a.Role < need:
		return Access{}, httpx.Forbidden()
	}
	return a, nil
}

func (s *Service) requireShare(ctx context.Context, q db.DBTX, actor, docID uuid.UUID) (Access, error) {
	a, err := s.Access(ctx, q, actor, docID, Viewer)
	if err == nil && !a.CanShare {
		err = httpx.Forbidden()
	}
	return a, err
}

// shareTx chạy fn trong transaction đã khoá project và kiểm tra lại quyền chia sẻ (quyền có thể vừa bị gỡ).
func (s *Service) shareTx(ctx context.Context, actor, docID uuid.UUID, fn func(tx pgx.Tx) error) error {
	a, err := s.requireShare(ctx, s.pool, actor, docID)
	if err != nil {
		return err
	}
	return db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		if err := s.projects.Touch(ctx, tx, a.ProjectID); err != nil {
			return err
		}
		if _, err := s.requireShare(ctx, tx, actor, docID); err != nil {
			return err
		}
		return fn(tx)
	})
}

func shareRank(role string) int { return slices.Index(shareRoles, role) + 1 } // 0 nếu không hợp lệ

// AddShares mời email vào tài liệu (hoặc đổi vai trò và gửi lại email nếu đã có). Email chỉ gửi sau khi commit.
func (s *Service) AddShares(ctx context.Context, actor httpx.Principal, docID uuid.UUID, emails []string, role string) ([]ShareResult, error) {
	a, err := s.requireShare(ctx, s.pool, actor.ID, docID)
	if err != nil {
		return nil, err
	}
	rank := shareRank(role)
	if rank == 0 {
		return nil, httpx.Invalid("Vai trò không hợp lệ.")
	}
	if len(emails) == 0 || len(emails) > maxShareEmails {
		return nil, httpx.Invalid("Mỗi lần mời từ 1 đến 20 email.")
	}
	if !s.limiter.Allow("invite:"+actor.ID.String(), len(emails), 100, 24*time.Hour) {
		return nil, httpx.RateLimited()
	}
	results := make([]ShareResult, 0, len(emails))
	title := ""
	err = s.shareTx(ctx, actor.ID, docID, func(tx pgx.Tx) error {
		seen := map[string]bool{}
		for _, raw := range emails {
			email, ok := mail.Normalize(raw)
			if !ok {
				results = append(results, ShareResult{Email: strings.TrimSpace(raw), Status: "invalid"})
				continue
			}
			if seen[email] {
				continue
			}
			seen[email] = true
			have, err := s.repo.ProjectRole(ctx, tx, docID, email)
			if err != nil {
				return err
			}
			if have >= rank { // vai trò từ project đã đủ (member = 2 = commenter)
				results = append(results, ShareResult{Email: email, Status: "already_member"})
				continue
			}
			if err := s.repo.UpsertShare(ctx, tx, docID, email, role, actor.ID); err != nil {
				return err
			}
			results = append(results, ShareResult{Email: email, Status: "sent"})
		}
		var err error
		title, err = s.repo.Title(ctx, tx, docID)
		return err
	})
	if err != nil {
		return nil, err
	}
	budget, cancel := context.WithTimeout(ctx, shareSendTotal)
	defer cancel()
	for i := range results {
		if results[i].Status != "sent" {
			continue
		}
		if err := s.sendShare(budget, results[i].Email, actor.Name, title, a.ProjectID, docID, role); err != nil {
			slog.Error("gửi email chia sẻ lỗi", "err", err.Error())
			results[i].Status = "send_failed"
			if err := s.repo.SetSendFailed(ctx, s.pool, docID, results[i].Email); err != nil {
				return nil, err
			}
		}
	}
	return results, nil
}

func (s *Service) sendShare(ctx context.Context, to, inviter, title string, pid, docID uuid.UUID, role string) error {
	who := inviter
	if who == "" {
		who = "Một người dùng Marko"
	}
	verb := map[string]string{"viewer": "xem", "commenter": "bình luận", "editor": "chỉnh sửa"}[role]
	msg, err := mail.Content{
		Subject:     who + ` đã chia sẻ "` + title + `" với bạn`,
		Heading:     who + ` đã chia sẻ "` + title + `" với bạn`,
		Paragraphs:  []string{who + " mời bạn " + verb + ` tài liệu "` + title + `".`},
		ActionLabel: "Mở tài liệu",
		ActionURL:   s.cfg.AppOrigin + "/p/" + pid.String() + "/d/" + docID.String(),
		Footer:      "Hãy đăng nhập bằng đúng địa chỉ email này để mở tài liệu.",
	}.Message(to)
	if err != nil {
		return err
	}
	sctx, cancel := context.WithTimeout(ctx, shareSendEach)
	defer cancel()
	return s.mailer.Send(sctx, msg)
}

// SetShareRole đổi vai trò của một lời mời; editor đích danh được đổi cả của chính mình.
func (s *Service) SetShareRole(ctx context.Context, actor, docID uuid.UUID, rawEmail, role string) (Share, error) {
	if shareRank(role) == 0 {
		return Share{}, httpx.Invalid("Vai trò không hợp lệ.")
	}
	email, ok := mail.Normalize(rawEmail)
	if !ok {
		return Share{}, httpx.Invalid("Email không hợp lệ.")
	}
	err := s.shareTx(ctx, actor, docID, func(tx pgx.Tx) error {
		if found, err := s.repo.SetShareRole(ctx, tx, docID, email, role); err != nil {
			return err
		} else if !found {
			return httpx.NotFound()
		}
		return nil
	})
	if err != nil {
		return Share{}, err
	}
	shares, err := s.repo.Shares(ctx, s.pool, docID)
	if err != nil {
		return Share{}, err
	}
	for _, sh := range shares {
		if sh.Email == email {
			return sh, nil
		}
	}
	return Share{}, httpx.NotFound() // vừa bị xoá ở nơi khác
}

func (s *Service) RemoveShare(ctx context.Context, actor, docID uuid.UUID, rawEmail string) error {
	email, ok := mail.Normalize(rawEmail)
	if !ok {
		return httpx.Invalid("Email không hợp lệ.")
	}
	return s.shareTx(ctx, actor, docID, func(tx pgx.Tx) error { return s.repo.DeleteShare(ctx, tx, docID, email) })
}

func (s *Service) SetLinkRole(ctx context.Context, actor, docID uuid.UUID, role string) error {
	if role != "restricted" && shareRank(role) == 0 {
		return httpx.Invalid("Quyền của đường liên kết không hợp lệ.")
	}
	return s.shareTx(ctx, actor, docID, func(tx pgx.Tx) error { return s.repo.SetLinkRole(ctx, tx, docID, role) })
}

func (s *Service) Sharing(ctx context.Context, actor, docID uuid.UUID) (Sharing, error) {
	a, err := s.requireShare(ctx, s.pool, actor, docID)
	if err != nil {
		return Sharing{}, err
	}
	out := Sharing{LinkRole: a.LinkRole}
	if out.Members, err = s.repo.ProjectMembers(ctx, s.pool, docID); err != nil {
		return out, err
	}
	out.Shares, err = s.repo.Shares(ctx, s.pool, docID)
	return out, err
}

// People: người có thể được nhắc trong comment, theo tên.
func (s *Service) People(ctx context.Context, actor, docID uuid.UUID) ([]member.Person, error) {
	if _, err := s.Access(ctx, s.pool, actor, docID, Commenter); err != nil {
		return nil, err
	}
	return s.repo.People(ctx, s.pool, docID)
}

// FilterPeople giữ lại những id còn nhắc được (cùng điều kiện với People); cho comment, trong transaction của nó.
func (s *Service) FilterPeople(ctx context.Context, q db.DBTX, docID uuid.UUID, ids []uuid.UUID) ([]uuid.UUID, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	return s.repo.FilterPeople(ctx, q, docID, ids)
}

// Shared: tài liệu được mời đích danh tới tôi mà tôi không là thành viên project.
func (s *Service) Shared(ctx context.Context, actor uuid.UUID) ([]SharedDoc, error) {
	return s.repo.Shared(ctx, s.pool, actor)
}

// DeleteSharesByEmail cho xoá tài khoản, trong transaction của người gọi.
func (s *Service) DeleteSharesByEmail(ctx context.Context, q db.DBTX, email string) error {
	return s.repo.DeleteSharesByEmail(ctx, q, email)
}
