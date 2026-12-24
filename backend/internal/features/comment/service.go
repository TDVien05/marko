package comment

import (
	"context"
	"slices"
	"strings"
	"time"
	"unicode/utf16"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"marko/internal/features/document"
	"marko/internal/features/member"
	"marko/internal/features/notification"
	"marko/internal/features/project"
	"marko/internal/platform/bg"
	"marko/internal/platform/db"
	"marko/internal/platform/httpx"
	"marko/internal/platform/ratelimit"
)

type Service struct {
	pool     *pgxpool.Pool
	repo     Repository
	members  *member.Service
	docs     *document.Service
	projects *project.Service
	notifier *notification.Service
	bg       *bg.Runner
	limiter  *ratelimit.Limiter
}

func NewService(pool *pgxpool.Pool, members *member.Service, docs *document.Service, projects *project.Service,
	notifier *notification.Service, runner *bg.Runner, lim *ratelimit.Limiter) *Service {
	return &Service{pool: pool, members: members, docs: docs, projects: projects, notifier: notifier, bg: runner, limiter: lim}
}

func utf16Len(s string) int { return len(utf16.Encode([]rune(s))) }

func cleanBody(s string) (string, error) {
	s = strings.TrimSpace(s)
	if n := utf8.RuneCountInString(s); n < 1 || n > 5000 || strings.ContainsRune(s, 0) {
		return "", httpx.Invalid("Nội dung comment phải có 1 đến 5.000 ký tự.")
	}
	return s, nil
}

func validateAnchor(a *Anchor) error {
	if a == nil {
		return nil
	}
	bad := httpx.Invalid("Vùng chọn không hợp lệ.")
	n := utf16Len(a.Exact)
	if n < 1 || n > 2000 || strings.TrimSpace(a.Exact) == "" {
		return bad
	}
	if utf16Len(a.Prefix) > 64 || utf16Len(a.Suffix) > 64 || a.Start < 0 || a.End-a.Start != n {
		return bad
	}
	if strings.ContainsRune(a.Exact+a.Prefix+a.Suffix, 0) {
		return bad
	}
	return nil
}

func dedupe(ids []uuid.UUID) ([]uuid.UUID, error) {
	if len(ids) > 50 {
		return nil, httpx.Invalid("Nhắc tối đa 50 người trong một comment.")
	}
	var out []uuid.UUID
	for _, id := range ids {
		if !slices.Contains(out, id) {
			out = append(out, id)
		}
	}
	return out, nil
}

func (s *Service) allow(actor uuid.UUID) error {
	if !s.limiter.Allow("comment:"+actor.String(), 1, 30, time.Minute) {
		return httpx.RateLimited()
	}
	return nil
}

func (s *Service) notify(ev notification.Event) {
	s.bg.Go("notify-comment", time.Minute, func(ctx context.Context) { s.notifier.Notify(ctx, ev) })
}

func (s *Service) List(ctx context.Context, actor, docID uuid.UUID) (ThreadList, error) {
	if _, _, err := s.docs.RequireDocMember(ctx, actor, docID); err != nil {
		return ThreadList{}, err
	}
	ts, err := s.repo.Threads(ctx, s.pool, byDocument, docID)
	if err != nil {
		return ThreadList{}, err
	}
	latest, err := s.repo.LatestVersion(ctx, s.pool, docID)
	return ThreadList{LatestVersion: latest, Threads: ts}, err
}

type NewThread struct {
	ID         uuid.UUID   `json:"id"`
	CommentID  uuid.UUID   `json:"commentId"`
	VersionID  uuid.UUID   `json:"versionId"`
	Anchor     *Anchor     `json:"anchor"`
	Body       string      `json:"body"`
	MentionIDs []uuid.UUID `json:"mentionIds"`
}

// CreateThread trả created=false khi đây là yêu cầu gửi lại (cùng ID, cùng tác giả).
func (s *Service) CreateThread(ctx context.Context, actor httpx.Principal, docID uuid.UUID, in NewThread) (t Thread, created bool, err error) {
	pid, _, err := s.docs.RequireDocMember(ctx, actor.ID, docID)
	if err != nil {
		return t, false, err
	}
	if err := s.allow(actor.ID); err != nil {
		return t, false, err
	}
	if in.ID == uuid.Nil || in.CommentID == uuid.Nil || in.VersionID == uuid.Nil {
		return t, false, httpx.Invalid("Thiếu ID thread, comment hoặc version.")
	}
	body, err := cleanBody(in.Body)
	if err != nil {
		return t, false, err
	}
	if err := validateAnchor(in.Anchor); err != nil {
		return t, false, err
	}
	mentions, err := dedupe(in.MentionIDs)
	if err != nil {
		return t, false, err
	}
	if ok, err := s.docs.VersionInDocument(ctx, s.pool, docID, in.VersionID); err != nil {
		return t, false, err
	} else if !ok {
		return t, false, httpx.Invalid("Version không thuộc tài liệu này.")
	}
	if mentions, err = s.members.FilterMembers(ctx, s.pool, pid, mentions); err != nil {
		return t, false, err
	}

	err = db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		inserted, err := s.repo.InsertThread(ctx, tx, in.ID, docID, in.VersionID, in.Anchor)
		if err != nil || !inserted {
			return err // trùng ID thread: để bên dưới phân biệt gửi lại với xung đột
		}
		ok, err := s.repo.InsertComment(ctx, tx, in.CommentID, in.ID, actor.ID, body)
		if err != nil {
			return err
		}
		if !ok {
			return httpx.Conflict("CONFLICT", "ID comment đã được dùng ở nơi khác.")
		}
		if err := s.repo.AddMentions(ctx, tx, in.CommentID, mentions); err != nil {
			return err
		}
		if err := s.projects.Touch(ctx, tx, pid); err != nil {
			return err
		}
		created = true
		return nil
	})
	if err != nil {
		return t, false, err
	}
	if !created {
		firstID, author, err := s.repo.FirstComment(ctx, s.pool, in.ID)
		if err != nil {
			return t, false, err
		}
		d, found, err := s.repo.ThreadDoc(ctx, s.pool, in.ID)
		if err != nil {
			return t, false, err
		}
		if !found || d != docID || firstID != in.CommentID || author == nil || *author != actor.ID {
			return t, false, httpx.Conflict("CONFLICT", "ID thread đã được dùng ở nơi khác.")
		}
	}
	ts, err := s.repo.Threads(ctx, s.pool, byThread, in.ID)
	if err != nil {
		return t, false, err
	}
	if len(ts) != 1 {
		return t, false, httpx.NotFound()
	}
	if created {
		ev := notification.Event{Kind: notification.NewThread, ProjectID: pid, DocID: docID, ThreadID: in.ID,
			CommentID: in.CommentID, ActorID: actor.ID, ActorName: actor.Name, Body: body, MentionIDs: mentions}
		if in.Anchor != nil {
			ev.Quote = in.Anchor.Exact
		}
		s.notify(ev)
	}
	return ts[0], created, nil
}

type NewReply struct {
	ID         uuid.UUID   `json:"id"`
	Body       string      `json:"body"`
	MentionIDs []uuid.UUID `json:"mentionIds"`
}

// threadAccess: thread -> tài liệu -> project -> membership.
func (s *Service) threadAccess(ctx context.Context, actor, threadID uuid.UUID) (docID, pid uuid.UUID, role member.Role, err error) {
	docID, found, err := s.repo.ThreadDoc(ctx, s.pool, threadID)
	if err != nil {
		return
	}
	if !found {
		err = httpx.NotFound()
		return
	}
	pid, role, err = s.docs.RequireDocMember(ctx, actor, docID)
	return
}

func (s *Service) Reply(ctx context.Context, actor httpx.Principal, threadID uuid.UUID, in NewReply) (c *Comment, created bool, err error) {
	docID, pid, _, err := s.threadAccess(ctx, actor.ID, threadID)
	if err != nil {
		return nil, false, err
	}
	if err := s.allow(actor.ID); err != nil {
		return nil, false, err
	}
	if in.ID == uuid.Nil {
		return nil, false, httpx.Invalid("Thiếu ID comment.")
	}
	body, err := cleanBody(in.Body)
	if err != nil {
		return nil, false, err
	}
	mentions, err := dedupe(in.MentionIDs)
	if err != nil {
		return nil, false, err
	}
	if mentions, err = s.members.FilterMembers(ctx, s.pool, pid, mentions); err != nil {
		return nil, false, err
	}
	err = db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		// Khoá thread: không mất reply khi comment cuối đang bị xoá, và mở lại thread atomically.
		resolved, found, err := s.repo.LockThread(ctx, tx, threadID)
		if err != nil {
			return err
		}
		if !found {
			return httpx.NotFound()
		}
		ok, err := s.repo.InsertComment(ctx, tx, in.ID, threadID, actor.ID, body)
		if err != nil || !ok {
			return err // !ok: gửi lại hoặc trùng ID, xử lý bên dưới
		}
		if err := s.repo.AddMentions(ctx, tx, in.ID, mentions); err != nil {
			return err
		}
		if resolved {
			if err := s.repo.Reopen(ctx, tx, threadID); err != nil {
				return err
			}
		}
		if err := s.projects.Touch(ctx, tx, pid); err != nil {
			return err
		}
		created = true
		return nil
	})
	if err != nil {
		return nil, false, err
	}
	if !created {
		meta, err := s.repo.CommentMeta(ctx, s.pool, in.ID)
		if err != nil {
			return nil, false, err
		}
		if meta == nil || meta.ThreadID != threadID || meta.Author == nil || *meta.Author != actor.ID {
			return nil, false, httpx.Conflict("CONFLICT", "ID comment đã được dùng ở nơi khác.")
		}
	}
	c, err = s.repo.Comment(ctx, s.pool, in.ID)
	if err != nil {
		return nil, false, err
	}
	if c == nil {
		return nil, false, httpx.NotFound()
	}
	if created {
		s.notify(notification.Event{Kind: notification.Reply, ProjectID: pid, DocID: docID, ThreadID: threadID,
			CommentID: in.ID, ActorID: actor.ID, ActorName: actor.Name, Body: body, MentionIDs: mentions,
			Quote: s.quote(ctx, threadID)})
	}
	return c, created, nil
}

func (s *Service) quote(ctx context.Context, threadID uuid.UUID) string {
	q, _ := s.repo.Quote(ctx, s.pool, threadID)
	return q
}

func (s *Service) Resolve(ctx context.Context, actor, threadID uuid.UUID, resolved bool) (Thread, error) {
	if _, _, _, err := s.threadAccess(ctx, actor, threadID); err != nil {
		return Thread{}, err
	}
	ok, err := s.repo.SetResolved(ctx, s.pool, threadID, resolved, actor)
	if err != nil {
		return Thread{}, err
	}
	if !ok {
		return Thread{}, httpx.NotFound()
	}
	ts, err := s.repo.Threads(ctx, s.pool, byThread, threadID)
	if err != nil {
		return Thread{}, err
	}
	if len(ts) != 1 {
		return Thread{}, httpx.NotFound()
	}
	return ts[0], nil
}

// commentAccess: comment -> thread -> tài liệu -> project -> membership. Comment đã xoá coi như không tồn tại.
func (s *Service) commentAccess(ctx context.Context, actor, commentID uuid.UUID) (*commentMeta, uuid.UUID, member.Role, error) {
	meta, err := s.repo.CommentMeta(ctx, s.pool, commentID)
	if err != nil {
		return nil, uuid.Nil, "", err
	}
	if meta == nil {
		return nil, uuid.Nil, "", httpx.NotFound()
	}
	pid, role, err := s.docs.RequireDocMember(ctx, actor, meta.DocID)
	if err != nil {
		return nil, uuid.Nil, "", err
	}
	if meta.Deleted {
		return nil, uuid.Nil, "", httpx.NotFound()
	}
	return meta, pid, role, nil
}

func (s *Service) Edit(ctx context.Context, actor httpx.Principal, commentID uuid.UUID, rawBody string, mentionIDs []uuid.UUID) (*Comment, error) {
	meta, pid, _, err := s.commentAccess(ctx, actor.ID, commentID)
	if err != nil {
		return nil, err
	}
	if meta.Author == nil || *meta.Author != actor.ID {
		return nil, httpx.Forbidden()
	}
	if err := s.allow(actor.ID); err != nil { // sửa có thể gửi email cho người mới được nhắc
		return nil, err
	}
	body, err := cleanBody(rawBody)
	if err != nil {
		return nil, err
	}
	mentions, err := dedupe(mentionIDs)
	if err != nil {
		return nil, err
	}
	if mentions, err = s.members.FilterMembers(ctx, s.pool, pid, mentions); err != nil {
		return nil, err
	}
	var added []uuid.UUID
	err = db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		old, deleted, found, err := s.repo.LockComment(ctx, tx, commentID)
		if err != nil {
			return err
		}
		if !found || deleted {
			return httpx.NotFound()
		}
		before, err := s.repo.Mentioned(ctx, tx, commentID)
		if err != nil {
			return err
		}
		for _, id := range mentions {
			if !slices.Contains(before, id) {
				added = append(added, id)
			}
		}
		if old == body && len(added) == 0 && len(before) == len(mentions) {
			return nil // không đổi gì
		}
		if err := s.repo.UpdateBody(ctx, tx, commentID, body); err != nil {
			return err
		}
		if err := s.repo.DeleteMentionsExcept(ctx, tx, commentID, mentions); err != nil {
			return err
		}
		return s.repo.AddMentions(ctx, tx, commentID, added)
	})
	if err != nil {
		return nil, err
	}
	c, err := s.repo.Comment(ctx, s.pool, commentID)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, httpx.NotFound()
	}
	if len(added) > 0 {
		s.notify(notification.Event{Kind: notification.Edit, ProjectID: pid, DocID: meta.DocID, ThreadID: meta.ThreadID,
			CommentID: commentID, ActorID: actor.ID, ActorName: actor.Name, Body: body, MentionIDs: added,
			Quote: s.quote(ctx, meta.ThreadID)})
	}
	return c, nil
}

func (s *Service) Delete(ctx context.Context, actor, commentID uuid.UUID) error {
	meta, _, role, err := s.commentAccess(ctx, actor, commentID)
	if err != nil {
		return err
	}
	if (meta.Author == nil || *meta.Author != actor) && role != member.Admin {
		return httpx.Forbidden()
	}
	return db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		// Khoá thread trước: reply đồng thời chờ ở đây nên không bị mất.
		if _, found, err := s.repo.LockThread(ctx, tx, meta.ThreadID); err != nil {
			return err
		} else if !found {
			return httpx.NotFound()
		}
		_, deleted, found, err := s.repo.LockComment(ctx, tx, commentID)
		if err != nil {
			return err
		}
		if !found || deleted {
			return httpx.NotFound()
		}
		live, err := s.repo.CountLiveExcept(ctx, tx, meta.ThreadID, commentID)
		if err != nil {
			return err
		}
		if live == 0 {
			return s.repo.DeleteThread(ctx, tx, meta.ThreadID)
		}
		return s.repo.SoftDelete(ctx, tx, commentID)
	})
}
