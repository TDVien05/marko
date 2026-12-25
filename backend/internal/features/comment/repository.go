package comment

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"marko/internal/features/member"
	"marko/internal/platform/db"
)

type Repository struct{}

// Các điều kiện WHERE dưới đây là hằng số, không bao giờ ghép dữ liệu người dùng.
const (
	byDocument = "t.document_id=$1"
	byThread   = "t.id=$1"
	byComment  = "c.id=$1"
)

func (Repository) InsertThread(ctx context.Context, q db.DBTX, id, docID, versionID uuid.UUID, anchor *Anchor, suggestion *string) (bool, error) {
	var a any
	if anchor != nil {
		b, err := json.Marshal(anchor)
		if err != nil {
			return false, err
		}
		a = b
	}
	tag, err := q.Exec(ctx, `insert into threads (id,document_id,version_id,anchor,suggestion) values ($1,$2,$3,$4::jsonb,$5) on conflict (id) do nothing`,
		id, docID, versionID, a, suggestion)
	return tag.RowsAffected() == 1, err
}

func (Repository) InsertComment(ctx context.Context, q db.DBTX, id, threadID, author uuid.UUID, body string) (bool, error) {
	tag, err := q.Exec(ctx, `insert into comments (id,thread_id,author_id,body) values ($1,$2,$3,$4) on conflict (id) do nothing`,
		id, threadID, author, body)
	return tag.RowsAffected() == 1, err
}

func (Repository) AddMentions(ctx context.Context, q db.DBTX, commentID uuid.UUID, users []uuid.UUID) error {
	if len(users) == 0 {
		return nil
	}
	_, err := q.Exec(ctx, `insert into comment_mentions (comment_id,user_id) select $1, unnest($2::uuid[]) on conflict do nothing`, commentID, users)
	return err
}

func (Repository) Mentioned(ctx context.Context, q db.DBTX, commentID uuid.UUID) ([]uuid.UUID, error) {
	rows, err := q.Query(ctx, `select user_id from comment_mentions where comment_id=$1`, commentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

func (Repository) DeleteMentionsExcept(ctx context.Context, q db.DBTX, commentID uuid.UUID, keep []uuid.UUID) error {
	if keep == nil {
		keep = []uuid.UUID{} // nil sẽ thành NULL và không xoá gì
	}
	_, err := q.Exec(ctx, `delete from comment_mentions where comment_id=$1 and not (user_id = any($2::uuid[]))`, commentID, keep)
	return err
}

// LockThread khoá dòng thread; found=false nếu thread không còn.
func (Repository) LockThread(ctx context.Context, q db.DBTX, id uuid.UUID) (resolved, found bool, err error) {
	err = q.QueryRow(ctx, `select resolved_at is not null from threads where id=$1 for update`, id).Scan(&resolved)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, false, nil
	}
	return resolved, err == nil, err
}

// LockSuggestion khoá dòng thread và đọc đề xuất; found=false nếu thread không còn.
func (Repository) LockSuggestion(ctx context.Context, q db.DBTX, id uuid.UUID) (suggestion, decision *string, found bool, err error) {
	err = q.QueryRow(ctx, `select suggestion, decision from threads where id=$1 for update`, id).Scan(&suggestion, &decision)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil, false, nil
	}
	return suggestion, decision, err == nil, err
}

// Decide ghi quyết định và resolve thread; người quyết định thay cho người resolve trước đó.
func (Repository) Decide(ctx context.Context, q db.DBTX, id uuid.UUID, decision string, by uuid.UUID) error {
	_, err := q.Exec(ctx, `update threads set decision=$2, resolved_at=now(), resolved_by=$3 where id=$1`, id, decision, by)
	return err
}

// ClearSuggestion xoá nội dung đề xuất; thread còn lại như thread thường.
func (Repository) ClearSuggestion(ctx context.Context, q db.DBTX, id uuid.UUID) error {
	_, err := q.Exec(ctx, `update threads set suggestion=null, decision=null where id=$1`, id)
	return err
}

// Reopen mở lại thread; đề xuất bị từ chối thì được quyết định lại, đã chấp nhận thì giữ nguyên.
func (Repository) Reopen(ctx context.Context, q db.DBTX, id uuid.UUID) error {
	_, err := q.Exec(ctx, `update threads set resolved_at=null, resolved_by=null, decision=nullif(decision, 'rejected') where id=$1`, id)
	return err
}

func (Repository) SetResolved(ctx context.Context, q db.DBTX, id uuid.UUID, resolved bool, by uuid.UUID) (bool, error) {
	tag, err := q.Exec(ctx, `update threads set
		resolved_at = case when $2 then coalesce(resolved_at, now()) else null end,
		resolved_by = case when $2 then coalesce(resolved_by, $3) else null end,
		decision = case when $2 then decision else nullif(decision, 'rejected') end
		where id=$1`, id, resolved, by)
	return tag.RowsAffected() == 1, err
}

func (Repository) DeleteThread(ctx context.Context, q db.DBTX, id uuid.UUID) error {
	_, err := q.Exec(ctx, `delete from threads where id=$1`, id)
	return err
}

// ThreadDoc trả về tài liệu chứa thread.
func (Repository) ThreadDoc(ctx context.Context, q db.DBTX, id uuid.UUID) (uuid.UUID, bool, error) {
	var d uuid.UUID
	err := q.QueryRow(ctx, `select document_id from threads where id=$1`, id).Scan(&d)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, false, nil
	}
	return d, err == nil, err
}

type commentMeta struct {
	ThreadID, DocID uuid.UUID
	Author          *uuid.UUID
	Deleted         bool
}

func (Repository) CommentMeta(ctx context.Context, q db.DBTX, id uuid.UUID) (*commentMeta, error) {
	var m commentMeta
	err := q.QueryRow(ctx, `select c.thread_id, t.document_id, c.author_id, c.deleted_at is not null
		from comments c join threads t on t.id=c.thread_id where c.id=$1`, id).Scan(&m.ThreadID, &m.DocID, &m.Author, &m.Deleted)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return &m, err
}

// LockComment khoá dòng comment; deleted báo comment đã bị xoá.
func (Repository) LockComment(ctx context.Context, q db.DBTX, id uuid.UUID) (body string, deleted, found bool, err error) {
	err = q.QueryRow(ctx, `select body, deleted_at is not null from comments where id=$1 for update`, id).Scan(&body, &deleted)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", false, false, nil
	}
	return body, deleted, err == nil, err
}

func (Repository) UpdateBody(ctx context.Context, q db.DBTX, id uuid.UUID, body string) error {
	_, err := q.Exec(ctx, `update comments set body=$2, edited_at=now() where id=$1`, id, body)
	return err
}

func (Repository) SoftDelete(ctx context.Context, q db.DBTX, id uuid.UUID) error {
	if _, err := q.Exec(ctx, `delete from comment_mentions where comment_id=$1`, id); err != nil {
		return err
	}
	_, err := q.Exec(ctx, `update comments set body='', deleted_at=now() where id=$1`, id)
	return err
}

func (Repository) CountLiveExcept(ctx context.Context, q db.DBTX, threadID, except uuid.UUID) (int, error) {
	var n int
	err := q.QueryRow(ctx, `select count(*) from comments where thread_id=$1 and id<>$2 and deleted_at is null`, threadID, except).Scan(&n)
	return n, err
}

func (Repository) LatestVersion(ctx context.Context, q db.DBTX, docID uuid.UUID) (int, error) {
	var n int
	err := q.QueryRow(ctx, `select coalesce(max(number),0) from document_versions where document_id=$1`, docID).Scan(&n)
	return n, err
}

// FirstComment trả về comment đầu tiên của thread, dùng để nhận ra yêu cầu gửi lại.
func (Repository) FirstComment(ctx context.Context, q db.DBTX, threadID uuid.UUID) (id uuid.UUID, author *uuid.UUID, err error) {
	err = q.QueryRow(ctx, `select id, author_id from comments where thread_id=$1 order by created_at, id limit 1`, threadID).Scan(&id, &author)
	return
}

// Threads tải thread, comment và mention bằng đúng ba truy vấn, không N+1.
func (r Repository) Threads(ctx context.Context, q db.DBTX, where string, arg uuid.UUID) ([]Thread, error) {
	rows, err := q.Query(ctx, `select t.id, t.version_id, v.number, t.anchor, t.resolved_at, ru.id, ru.name, ru.avatar_url, t.suggestion, t.decision, t.created_at
		from threads t
		join document_versions v on v.id=t.version_id
		left join users ru on ru.id=t.resolved_by
		where `+where+` order by t.created_at, t.id`, arg)
	if err != nil {
		return nil, err
	}
	threads := []Thread{}
	for rows.Next() {
		var t Thread
		var anchor []byte
		var rid *uuid.UUID
		var rname, ravatar *string
		if err := rows.Scan(&t.ID, &t.VersionID, &t.VersionNumber, &anchor, &t.ResolvedAt, &rid, &rname, &ravatar, &t.Suggestion, &t.Decision, &t.CreatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		if anchor != nil {
			t.Anchor = &Anchor{}
			if err := json.Unmarshal(anchor, t.Anchor); err != nil {
				rows.Close()
				return nil, err
			}
		}
		t.ResolvedBy = member.NewPerson(rid, rname, ravatar)
		t.CreatedAt = t.CreatedAt.UTC()
		if t.ResolvedAt != nil {
			u := t.ResolvedAt.UTC()
			t.ResolvedAt = &u
		}
		t.Comments = []Comment{}
		threads = append(threads, t)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	idx := make(map[uuid.UUID]int, len(threads))
	for i, t := range threads {
		idx[t.ID] = i
	}
	cs, err := r.comments(ctx, q, where, arg)
	if err != nil {
		return nil, err
	}
	for _, c := range cs {
		if i, ok := idx[c.ThreadID]; ok {
			threads[i].Comments = append(threads[i].Comments, c.Comment)
		}
	}
	return threads, nil
}

func (r Repository) Comment(ctx context.Context, q db.DBTX, id uuid.UUID) (*Comment, error) {
	cs, err := r.comments(ctx, q, byComment, id)
	if err != nil || len(cs) == 0 {
		return nil, err
	}
	return &cs[0].Comment, nil
}

func (Repository) comments(ctx context.Context, q db.DBTX, where string, arg uuid.UUID) ([]commentRow, error) {
	rows, err := q.Query(ctx, `select c.id, c.thread_id, c.body, c.created_at, c.edited_at, c.deleted_at is not null,
		u.id, u.name, u.avatar_url
		from comments c join threads t on t.id=c.thread_id left join users u on u.id=c.author_id
		where `+where+` order by c.created_at, c.id`, arg)
	if err != nil {
		return nil, err
	}
	var out []commentRow
	for rows.Next() {
		var c commentRow
		var uid *uuid.UUID
		var uname, uavatar *string
		if err := rows.Scan(&c.ID, &c.ThreadID, &c.Body, &c.CreatedAt, &c.EditedAt, &c.Deleted, &uid, &uname, &uavatar); err != nil {
			rows.Close()
			return nil, err
		}
		c.Author = member.NewPerson(uid, uname, uavatar)
		c.CreatedAt = c.CreatedAt.UTC()
		if c.EditedAt != nil {
			u := c.EditedAt.UTC()
			c.EditedAt = &u
		}
		c.Mentions = []member.Person{}
		out = append(out, c)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	idx := make(map[uuid.UUID]int, len(out))
	for i, c := range out {
		idx[c.ID] = i
	}
	mrows, err := q.Query(ctx, `select m.comment_id, u.id, u.name, u.avatar_url
		from comment_mentions m
		join comments c on c.id=m.comment_id
		join threads t on t.id=c.thread_id
		join users u on u.id=m.user_id
		where `+where+` order by u.name, u.id`, arg)
	if err != nil {
		return nil, err
	}
	defer mrows.Close()
	for mrows.Next() {
		var cid uuid.UUID
		var p member.Person
		if err := mrows.Scan(&cid, &p.ID, &p.Name, &p.AvatarURL); err != nil {
			return nil, err
		}
		if i, ok := idx[cid]; ok {
			out[i].Mentions = append(out[i].Mentions, p)
		}
	}
	return out, mrows.Err()
}
