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
	"golang.org/x/text/unicode/norm"

	"marko/internal/features/document"
	"marko/internal/features/notification"
	"marko/internal/features/project"
	"marko/internal/platform/db"
	"marko/internal/platform/httpx"
	"marko/internal/platform/ratelimit"
)

type Service struct {
	pool     *pgxpool.Pool
	repo     Repository
	docs     *document.Service
	projects *project.Service
	notifier *notification.Service
	limiter  *ratelimit.Limiter
}

func NewService(pool *pgxpool.Pool, docs *document.Service, projects *project.Service,
	notifier *notification.Service, lim *ratelimit.Limiter) *Service {
	return &Service{pool: pool, docs: docs, projects: projects, notifier: notifier, limiter: lim}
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

// cleanSuggestion chuẩn hoá đề xuất như nội dung tài liệu (NFC, xuống dòng \n). Không cắt khoảng trắng: nó thuộc đoạn được thay.
func cleanSuggestion(s *string, a *Anchor) (*string, error) {
	if s == nil {
		return nil, nil
	}
	if a == nil {
		return nil, httpx.Invalid("Đề xuất sửa phải gắn với một đoạn văn.")
	}
	v := norm.NFC.String(strings.ReplaceAll(strings.ReplaceAll(*s, "\r\n", "\n"), "\r", "\n"))
	if utf8.RuneCountInString(v) > 2000 || strings.ContainsRune(v, 0) {
		return nil, httpx.Invalid("Nội dung đề xuất tối đa 2.000 ký tự.")
	}
	if v == a.Exact {
		return nil, httpx.Invalid("Đề xuất giống hệt đoạn gốc.")
	}
	return &v, nil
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

func (s *Service) List(ctx context.Context, actor, docID uuid.UUID) (ThreadList, error) {
	if _, err := s.docs.Access(ctx, s.pool, actor, docID, document.Commenter); err != nil {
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
	Suggestion *string     `json:"suggestion"`
	Body       string      `json:"body"` // được để trống khi có suggestion
	MentionIDs []uuid.UUID `json:"mentionIds"`
}

// CreateThread trả created=false khi đây là yêu cầu gửi lại (cùng ID, cùng tác giả).
func (s *Service) CreateThread(ctx context.Context, actor httpx.Principal, docID uuid.UUID, in NewThread) (t Thread, created bool, err error) {
	a, err := s.docs.Access(ctx, s.pool, actor.ID, docID, document.Commenter)
	if err != nil {
		return t, false, err
	}
	if err := s.allow(actor.ID); err != nil {
		return t, false, err
	}
	if in.ID == uuid.Nil || in.CommentID == uuid.Nil || in.VersionID == uuid.Nil {
		return t, false, httpx.Invalid("Thiếu ID thread, comment hoặc version.")
	}
	if err := validateAnchor(in.Anchor); err != nil {
		return t, false, err
	}
	suggestion, err := cleanSuggestion(in.Suggestion, in.Anchor)
	if err != nil {
		return t, false, err
	}
	body := ""
	if suggestion == nil || strings.TrimSpace(in.Body) != "" {
		if body, err = cleanBody(in.Body); err != nil {
			return t, false, err
		}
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

	err = db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		// Khoá project trước mọi khoá khác (cùng thứ tự với xoá tài khoản). Gửi lại cùng ID cũng cập nhật updated_at.
		if err := s.projects.Touch(ctx, tx, a.ProjectID); err != nil {
			return err
		}
		// Kiểm tra lại sau khi khoá: quyền comment có thể vừa bị gỡ.
		if _, err := s.docs.Access(ctx, tx, actor.ID, docID, document.Commenter); err != nil {
			return err
		}
		// Lọc sau khi khoá: người vừa mất quyền chỉ mất lượt nhắc, không làm hỏng comment.
		if mentions, err = s.docs.FilterPeople(ctx, tx, docID, mentions); err != nil {
			return err
		}
		inserted, err := s.repo.InsertThread(ctx, tx, in.ID, docID, in.VersionID, in.Anchor, suggestion)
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
		if err := s.notifier.RecordComment(ctx, tx, notification.Thread, in.CommentID, mentions); err != nil {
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
	return ts[0], created, nil
}

type NewReply struct {
	ID         uuid.UUID   `json:"id"`
	Body       string      `json:"body"`
	MentionIDs []uuid.UUID `json:"mentionIds"`
}

// threadAccess: thread -> tài liệu -> vai trò. Không thấy thread: 404.
func (s *Service) threadAccess(ctx context.Context, actor, threadID uuid.UUID, need document.Role) (docID uuid.UUID, a document.Access, err error) {
	docID, found, err := s.repo.ThreadDoc(ctx, s.pool, threadID)
	if err != nil {
		return
	}
	if !found {
		err = httpx.NotFound()
		return
	}
	a, err = s.docs.Access(ctx, s.pool, actor, docID, need)
	return
}

func (s *Service) Reply(ctx context.Context, actor httpx.Principal, threadID uuid.UUID, in NewReply) (c *Comment, created bool, err error) {
	docID, a, err := s.threadAccess(ctx, actor.ID, threadID, document.Commenter)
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
	err = db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		if err := s.projects.Touch(ctx, tx, a.ProjectID); err != nil { // khoá project trước, xem CreateThread
			return err
		}
		if _, err := s.docs.Access(ctx, tx, actor.ID, docID, document.Commenter); err != nil { // quyền có thể vừa bị gỡ
			return err
		}
		if mentions, err = s.docs.FilterPeople(ctx, tx, docID, mentions); err != nil {
			return err
		}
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
		if err := s.notifier.RecordComment(ctx, tx, notification.Reply, in.ID, mentions); err != nil {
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
	return c, created, nil
}

func (s *Service) Resolve(ctx context.Context, actor, threadID uuid.UUID, resolved bool) (Thread, error) {
	if _, _, err := s.threadAccess(ctx, actor, threadID, document.Commenter); err != nil {
		return Thread{}, err
	}
	ok, err := s.repo.SetResolved(ctx, s.pool, threadID, resolved, actor)
	if err != nil {
		return Thread{}, err
	}
	if !ok {
		return Thread{}, httpx.NotFound()
	}
	return s.thread(ctx, threadID)
}

func (s *Service) thread(ctx context.Context, threadID uuid.UUID) (Thread, error) {
	ts, err := s.repo.Threads(ctx, s.pool, byThread, threadID)
	if err != nil {
		return Thread{}, err
	}
	if len(ts) != 1 {
		return Thread{}, httpx.NotFound()
	}
	return ts[0], nil
}

// editorThread trả tài liệu của thread; chỉ editor trở lên được quyết định đề xuất.
func (s *Service) editorThread(ctx context.Context, actor, threadID uuid.UUID) (uuid.UUID, error) {
	docID, _, err := s.threadAccess(ctx, actor, threadID, document.Editor)
	return docID, err
}

const (
	accepted = "accepted"
	rejected = "rejected"
)

var errDecided = httpx.Conflict("CONFLICT", "Đề xuất này đã được xử lý.")

// lockSuggestion khoá thread rồi trả quyết định hiện có; lỗi nếu thread không phải đề xuất.
func (s *Service) lockSuggestion(ctx context.Context, tx pgx.Tx, threadID uuid.UUID) (*string, error) {
	suggestion, decision, found, err := s.repo.LockSuggestion(ctx, tx, threadID)
	switch {
	case err != nil:
		return nil, err
	case !found:
		return nil, httpx.NotFound()
	case suggestion == nil:
		return nil, httpx.Invalid("Thread này không phải đề xuất sửa.")
	}
	return decision, nil
}

// Accept lưu file đã áp dụng đề xuất thành version mới và đánh dấu thread trong cùng transaction.
// Gửi lại lần chấp nhận đã thành công (nội dung trùng version mới nhất) thì trả version đó, created=false.
func (s *Service) Accept(ctx context.Context, actor, threadID uuid.UUID, base *uuid.UUID, filename string, data []byte) (document.VersionResult, bool, error) {
	docID, err := s.editorThread(ctx, actor, threadID)
	if err != nil {
		return document.VersionResult{}, false, err
	}
	if base == nil {
		return document.VersionResult{}, false, httpx.Invalid("Thiếu tham số base.")
	}
	return s.docs.AddVersion(ctx, actor, docID, base, filename, data, func(tx pgx.Tx, same bool) error {
		decision, err := s.lockSuggestion(ctx, tx, threadID)
		if err != nil {
			return err
		}
		if decision != nil {
			if *decision == accepted && same {
				return nil
			}
			return errDecided
		}
		return s.repo.Decide(ctx, tx, threadID, accepted, actor)
	})
}

func (s *Service) Reject(ctx context.Context, actor, threadID uuid.UUID) (Thread, error) {
	if _, err := s.editorThread(ctx, actor, threadID); err != nil {
		return Thread{}, err
	}
	err := db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		decision, err := s.lockSuggestion(ctx, tx, threadID)
		if err != nil {
			return err
		}
		if decision != nil {
			if *decision == rejected { // gửi lại
				return nil
			}
			return errDecided
		}
		return s.repo.Decide(ctx, tx, threadID, rejected, actor)
	})
	if err != nil {
		return Thread{}, err
	}
	return s.thread(ctx, threadID)
}

// commentAccess: comment -> thread -> tài liệu -> vai trò (cần ít nhất commenter). Comment đã xoá coi như không tồn tại.
func (s *Service) commentAccess(ctx context.Context, actor, commentID uuid.UUID) (*commentMeta, document.Access, error) {
	meta, err := s.repo.CommentMeta(ctx, s.pool, commentID)
	if err != nil {
		return nil, document.Access{}, err
	}
	if meta == nil {
		return nil, document.Access{}, httpx.NotFound()
	}
	a, err := s.docs.Access(ctx, s.pool, actor, meta.DocID, document.Commenter)
	if err != nil {
		return nil, a, err
	}
	if meta.Deleted {
		return nil, a, httpx.NotFound()
	}
	return meta, a, nil
}

func (s *Service) Edit(ctx context.Context, actor httpx.Principal, commentID uuid.UUID, rawBody string, mentionIDs []uuid.UUID) (*Comment, error) {
	meta, a, err := s.commentAccess(ctx, actor.ID, commentID)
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
	var added []uuid.UUID
	err = db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		if err := s.projects.Touch(ctx, tx, a.ProjectID); err != nil { // khoá project trước, xem CreateThread
			return err
		}
		if _, err := s.docs.Access(ctx, tx, actor.ID, meta.DocID, document.Commenter); err != nil { // quyền có thể vừa bị gỡ
			return err
		}
		if mentions, err = s.docs.FilterPeople(ctx, tx, meta.DocID, mentions); err != nil {
			return err
		}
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
		if err := s.repo.AddMentions(ctx, tx, commentID, added); err != nil {
			return err
		}
		if len(added) == 0 {
			return nil
		}
		return s.notifier.RecordComment(ctx, tx, notification.Mention, commentID, added)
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
	return c, nil
}

func (s *Service) Delete(ctx context.Context, actor, commentID uuid.UUID) error {
	meta, a, err := s.commentAccess(ctx, actor, commentID)
	if err != nil {
		return err
	}
	if (meta.Author == nil || *meta.Author != actor) && a.Role != document.Owner {
		return httpx.Forbidden()
	}
	return db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		if err := s.projects.Touch(ctx, tx, a.ProjectID); err != nil { // khoá project trước, xem CreateThread
			return err
		}
		now, err := s.docs.Access(ctx, tx, actor, meta.DocID, document.Commenter) // quyền có thể vừa bị gỡ
		if err != nil {
			return err
		}
		if (meta.Author == nil || *meta.Author != actor) && now.Role != document.Owner {
			return httpx.Forbidden()
		}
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
		// Comment mở thread bị xoá thì nội dung đề xuất cũng bị xoá thật, đề xuất coi như rút lại.
		if first, _, err := s.repo.FirstComment(ctx, tx, meta.ThreadID); err != nil {
			return err
		} else if first == commentID {
			if err := s.repo.ClearSuggestion(ctx, tx, meta.ThreadID); err != nil {
				return err
			}
		}
		return s.repo.SoftDelete(ctx, tx, commentID)
	})
}
