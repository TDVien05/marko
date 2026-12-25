package notification

import (
	"context"
	"log/slog"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"marko/internal/platform/config"
	"marko/internal/platform/db"
	"marko/internal/platform/mail"
)

type Service struct {
	pool   *pgxpool.Pool
	repo   Repository
	cfg    config.Config
	mailer mail.Mailer
	mu     sync.Mutex // bao một lượt gửi email: Close chờ lượt đang chạy xong
}

func NewService(pool *pgxpool.Pool, cfg config.Config, mailer mail.Mailer) *Service {
	return &Service{pool: pool, cfg: cfg, mailer: mailer}
}

// RecordComment ghi thông báo cho comment trong transaction của người gọi: lỗi thì rollback cả comment.
// kind là Thread (thread mới), Reply (trả lời) hoặc Mention (sửa comment, mentions là người mới được nhắc).
func (s *Service) RecordComment(ctx context.Context, tx db.DBTX, kind Kind, commentID uuid.UUID, mentions []uuid.UUID) error {
	return s.repo.RecordComment(ctx, tx, kind, commentID, mentions)
}

// RecordVersion ghi thông báo version mới trong transaction upload.
func (s *Service) RecordVersion(ctx context.Context, tx db.DBTX, versionID uuid.UUID) error {
	return s.repo.RecordVersion(ctx, tx, versionID)
}

func (s *Service) List(ctx context.Context, actor uuid.UUID) (List, error) {
	return s.repo.List(ctx, s.pool, actor)
}

func (s *Service) MarkRead(ctx context.Context, actor uuid.UUID, ids []uuid.UUID) error {
	return s.repo.MarkRead(ctx, s.pool, actor, ids)
}

func (s *Service) MarkReadUpTo(ctx context.Context, actor uuid.UUID, upTo time.Time) error {
	return s.repo.MarkReadUpTo(ctx, s.pool, actor, upTo)
}

func (s *Service) Cleanup(ctx context.Context) error { return s.repo.Cleanup(ctx, s.pool) }

// Run gửi email đến hạn mỗi delay/2 và dọn thông báo quá 90 ngày (lúc khởi động rồi mỗi giờ) cho đến khi ctx dừng.
// Lượt đang gửi không bị huỷ khi ctx dừng, chỉ không nhận nhóm mới.
func (s *Service) Run(ctx context.Context) {
	delay := s.cfg.NotifyDelay
	send := time.NewTicker(delay / 2)
	defer send.Stop()
	clean := time.NewTicker(time.Hour)
	defer clean.Stop()
	s.cleanup(ctx)
	for {
		select {
		case <-ctx.Done():
			return
		case <-send.C:
			// Lượt đang gửi không bị huỷ khi ctx dừng: chỉ không nhận nhóm mới (xem sendDue).
			s.sendDue(context.WithoutCancel(ctx), ctx, false)
		case <-clean.C:
			s.cleanup(ctx)
		}
	}
}

func (s *Service) cleanup(ctx context.Context) {
	if err := s.Cleanup(ctx); err != nil && ctx.Err() == nil {
		slog.Error("dọn thông báo cũ lỗi", "err", err.Error())
	}
}

// Close chờ lượt đang gửi xong. Không xả hàng chờ: nó nằm trong database nên bản chạy sau gửi tiếp, còn xả ngay
// trước khi bị SIGKILL thì dễ gửi trùng. NotifyDelay = 0 (chỉ có trong test) không có vòng nền nên xả ở đây.
func (s *Service) Close(ctx context.Context) {
	if s.cfg.NotifyDelay == 0 {
		s.sendDue(ctx, ctx, true)
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
}

// sendDue làm việc với ctx; stop dừng việc nhận nhóm mới (nhưng không huỷ nhóm đang gửi).
func (s *Service) sendDue(ctx, stop context.Context, all bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	groups, err := s.repo.Groups(ctx, s.pool, s.cfg.NotifyDelay, all)
	if err != nil {
		if ctx.Err() == nil {
			slog.Error("lấy nhóm thông báo đến hạn lỗi", "err", err.Error())
		}
		return
	}
	for _, g := range groups {
		if stop.Err() != nil {
			return
		}
		s.sendGroup(ctx, g)
	}
}

func (s *Service) sendGroup(ctx context.Context, g group) {
	ids, until, err := s.repo.Claim(ctx, s.pool, g)
	if err != nil {
		slog.Error("nhận việc gửi email thông báo lỗi", "err", err.Error())
		return
	}
	if len(ids) == 0 {
		return // bản khác đã nhận
	}
	sctx, cancel := context.WithTimeout(ctx, 10*time.Second) // ngắn hơn hẳn leaseTime
	defer cancel()
	rows, err := s.repo.MailRows(sctx, s.pool, ids)
	if err == nil && len(rows) > 0 {
		var msg mail.Message
		if msg, err = s.build(rows); err == nil {
			err = s.mailer.Send(sctx, msg)
		}
	}
	// ctx của lượt gửi có thể đã hết hạn, nhưng việc ghi kết quả vẫn phải chạy.
	rctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	if err == nil {
		if err := s.repo.Done(rctx, s.pool, ids, until); err != nil {
			slog.Error("ghi kết quả gửi email thông báo lỗi, có thể gửi trùng", "err", err.Error())
		}
		return
	}
	slog.Error("gửi email thông báo lỗi", "err", err.Error())
	gave, rerr := s.repo.Release(rctx, s.pool, ids, until, s.cfg.NotifyDelay)
	if rerr != nil {
		slog.Error("trả thông báo về hàng chờ email lỗi", "err", rerr.Error())
	} else if gave > 0 {
		slog.Error("bỏ gửi email thông báo sau 5 lần thử", "count", gave)
	}
}
