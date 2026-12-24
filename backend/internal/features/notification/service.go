// Package notification gửi email khi có comment (NOTI-1..4). Chạy nền, lỗi chỉ ghi log.
package notification

import (
	"context"
	"log/slog"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"marko/internal/platform/config"
	"marko/internal/platform/mail"
)

type Kind int

const (
	NewThread Kind = iota // thread mới: báo người @mention và người đã upload version của tài liệu
	Reply                 // trả lời: báo người @mention và người từng tham gia thread
	Edit                  // sửa comment: chỉ báo người mới được @mention
)

type Event struct {
	Kind       Kind
	ProjectID  uuid.UUID
	DocID      uuid.UUID
	ThreadID   uuid.UUID
	CommentID  uuid.UUID
	ActorID    uuid.UUID
	ActorName  string
	Body       string
	Quote      string      // đoạn trích của anchor, có thể rỗng
	MentionIDs []uuid.UUID // người mới được nhắc (đã lọc là thành viên)
}

type reason int

const (
	byMention reason = iota + 1
	byReply
	byUpload
)

type Service struct {
	pool   *pgxpool.Pool
	repo   Repository
	cfg    config.Config
	mailer mail.Mailer
}

func NewService(pool *pgxpool.Pool, cfg config.Config, mailer mail.Mailer) *Service {
	return &Service{pool: pool, cfg: cfg, mailer: mailer}
}

func trunc(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n]) + "…"
	}
	return s
}

// Notify tìm người nhận (khử trùng lặp, trừ người thực hiện, tôn trọng tắt email, chỉ thành viên hiện tại) và gửi.
func (s *Service) Notify(ctx context.Context, ev Event) {
	why := map[uuid.UUID]reason{}
	add := func(ids []uuid.UUID, r reason) {
		for _, id := range ids {
			if old, ok := why[id]; !ok || r < old {
				why[id] = r
			}
		}
	}
	add(ev.MentionIDs, byMention)
	switch ev.Kind {
	case Reply:
		ids, err := s.repo.Participants(ctx, s.pool, ev.ThreadID, ev.CommentID)
		if err != nil {
			slog.Error("lấy người tham gia thread lỗi", "err", err.Error())
		}
		add(ids, byReply)
	case NewThread:
		ids, err := s.repo.Uploaders(ctx, s.pool, ev.DocID)
		if err != nil {
			slog.Error("lấy người upload lỗi", "err", err.Error())
		}
		add(ids, byUpload)
	}
	if len(why) == 0 {
		return
	}
	ids := make([]uuid.UUID, 0, len(why))
	for id := range why {
		ids = append(ids, id)
	}
	recips, err := s.repo.Recipients(ctx, s.pool, ev.ProjectID, ids, ev.ActorID)
	if err != nil {
		slog.Error("lấy người nhận email lỗi", "err", err.Error())
		return
	}
	if len(recips) == 0 {
		return
	}
	projectName, docTitle, err := s.repo.Info(ctx, s.pool, ev.ProjectID, ev.DocID)
	if err != nil {
		slog.Error("lấy thông tin email lỗi", "err", err.Error())
		return
	}
	link := s.cfg.AppOrigin + "/p/" + ev.ProjectID.String() + "/d/" + ev.DocID.String() + "?thread=" + ev.ThreadID.String()
	for _, rc := range recips {
		var headline string
		switch why[rc.ID] {
		case byMention:
			headline = ev.ActorName + " đã nhắc đến bạn trong \"" + trunc(docTitle, 80) + "\""
		case byReply:
			headline = ev.ActorName + " đã trả lời trong thread bạn tham gia ở \"" + trunc(docTitle, 80) + "\""
		default:
			headline = ev.ActorName + " đã comment trên \"" + trunc(docTitle, 80) + "\""
		}
		msg, err := mail.Content{
			Subject:     headline,
			Heading:     headline,
			Paragraphs:  []string{"Project: " + projectName + " · Tài liệu: " + docTitle},
			Quote:       trunc(strings.TrimSpace(ev.Quote), 300),
			Body:        ev.ActorName + ":\n" + ev.Body,
			ActionLabel: "Xem thread",
			ActionURL:   link,
			Footer:      "Bạn có thể tắt email thông báo của project này trong phần cài đặt project.",
		}.Message(rc.Email)
		if err != nil {
			slog.Error("dựng email thông báo lỗi", "err", err.Error())
			continue
		}
		if err := s.mailer.Send(ctx, msg); err != nil {
			slog.Error("gửi email thông báo lỗi", "err", err.Error())
		}
	}
}
