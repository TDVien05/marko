package notification

import (
	"context"
	"time"

	"github.com/google/uuid"

	"marko/internal/features/member"
	"marko/internal/platform/db"
)

type Repository struct{}

// Mệnh đề đọc dùng chung cho danh sách, số chưa đọc và nội dung email: chỉ thông báo của người còn quyền comment
// trên tài liệu (thành viên project hoặc người được mời), và comment chưa bị xoá mềm (SoftDelete là update nên cascade không chạy).
const (
	visibleFrom = ` from notifications n
		join documents d on d.id=n.document_id
		join projects p on p.id=d.project_id
		left join memberships m on m.project_id=p.id and m.user_id=n.user_id
		left join comments c on c.id=n.comment_id
		left join threads t on t.id=c.thread_id
		left join document_versions v on v.id=n.version_id
		left join users a on a.id=coalesce(c.author_id, v.uploaded_by) `
	visibleWhere = ` (n.version_id is not null or c.deleted_at is null) and document_role(d.id, n.user_id) >= 2 `
)

// RecordComment: một câu insert...select. Người nhận còn quyền comment (document_role >= 2), khác tác giả comment, thuộc nhóm
// được mention, hoặc (kind reply) tác giả comment còn sống khác trong thread, hoặc (kind thread) người từng
// upload version, cộng mọi admin nếu thread là đề xuất sửa. Ghi lại cùng comment cho cùng người thì đặt lại thành chưa đọc, chưa gửi email.
func (Repository) RecordComment(ctx context.Context, q db.DBTX, kind Kind, commentID uuid.UUID, mentions []uuid.UUID) error {
	if mentions == nil {
		mentions = []uuid.UUID{}
	}
	_, err := q.Exec(ctx, `
		with c as (
			select c.id, c.author_id, c.thread_id, t.document_id, d.project_id, t.suggestion
			from comments c join threads t on t.id=c.thread_id join documents d on d.id=t.document_id
			where c.id=$1 and c.deleted_at is null
		), cand as (
			select u as user_id, 1 as pri from unnest($3::uuid[]) u
			union all
			select x.author_id, 2 from comments x, c
				where $2::text='reply' and x.thread_id=c.thread_id and x.id<>c.id and x.deleted_at is null and x.author_id is not null
			union all
			select v.uploaded_by, 3 from document_versions v, c
				where $2::text='thread' and v.document_id=c.document_id and v.uploaded_by is not null
			union all
			select a.user_id, 3 from memberships a, c
				where $2::text='thread' and c.suggestion is not null and a.project_id=c.project_id and a.role='admin'
		), pick as (
			select user_id, min(pri) as pri from cand group by user_id
		)
		insert into notifications (user_id, document_id, comment_id, kind)
		select p.user_id, c.document_id, c.id, case when p.pri=1 then 'mention' else $2::text end
		from pick p cross join c
		where p.user_id is distinct from c.author_id and document_role(c.document_id, p.user_id) >= 2
		on conflict (comment_id, user_id) do update set
			kind=excluded.kind, created_at=now(), read_at=null,
			email_done_at=null, email_after=now(), email_tries=0, email_claimed_until=null`,
		commentID, string(kind), mentions)
	return err
}

// RecordVersion báo mọi tác giả comment còn sống trong tài liệu (còn quyền comment), trừ người upload.
// Ai còn thông báo version chưa đọc của tài liệu thì thông báo đó chuyển sang version mới, giữ nguyên trạng thái email:
// sửa nhiều lần liên tiếp chỉ có một thông báo và tối đa một email cho tới khi đọc.
func (Repository) RecordVersion(ctx context.Context, q db.DBTX, versionID uuid.UUID) error {
	_, err := q.Exec(ctx, `
		with r as (select distinct c.author_id as user_id, v.document_id, v.id as version_id
		from document_versions v
			join threads t on t.document_id=v.document_id
			join comments c on c.thread_id=t.id and c.deleted_at is null and c.author_id is not null
		where v.id=$1 and c.author_id is distinct from v.uploaded_by and document_role(v.document_id, c.author_id) >= 2
		), moved as (
			update notifications n set version_id=r.version_id, created_at=now() from r
			where n.id = (select o.id from notifications o where o.user_id=r.user_id and o.document_id=r.document_id
				and o.kind='version' and o.read_at is null order by o.created_at desc, o.id desc limit 1)
			returning n.user_id
		)
		insert into notifications (user_id, document_id, version_id, kind)
		select user_id, document_id, version_id, 'version' from r where user_id not in (select user_id from moved)`, versionID)
	return err
}

func (Repository) List(ctx context.Context, q db.DBTX, userID uuid.UUID) (List, error) {
	out := List{Items: []Item{}}
	if err := q.QueryRow(ctx, `select count(*)`+visibleFrom+`where n.user_id=$1 and n.read_at is null and`+visibleWhere, userID).
		Scan(&out.Unread); err != nil {
		return out, err
	}
	rows, err := q.Query(ctx, `select n.id, n.kind, p.id, case when m.user_id is null then '' else p.name end, d.id, d.title, t.id, v.number, a.id, a.name, a.avatar_url,
		coalesce(case when c.body<>'' then left(c.body, 200) when t.suggestion='' then 'Đề xuất xoá đoạn này' else left(t.suggestion, 200) end, ''),
		n.created_at, n.read_at is not null`+visibleFrom+
		`where n.user_id=$1 and`+visibleWhere+`order by n.created_at desc, n.id desc limit 50`, userID)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var it Item
		var aid *uuid.UUID
		var aname, aavatar *string
		if err := rows.Scan(&it.ID, &it.Kind, &it.ProjectID, &it.ProjectName, &it.DocumentID, &it.DocumentTitle,
			&it.ThreadID, &it.VersionNumber, &aid, &aname, &aavatar, &it.Excerpt, &it.CreatedAt, &it.Read); err != nil {
			return out, err
		}
		it.Actor = member.NewPerson(aid, aname, aavatar)
		it.CreatedAt = it.CreatedAt.UTC()
		out.Items = append(out.Items, it)
	}
	return out, rows.Err()
}

// MarkRead chỉ đụng dòng của userID: ID của người khác bị bỏ qua.
func (Repository) MarkRead(ctx context.Context, q db.DBTX, userID uuid.UUID, ids []uuid.UUID) error {
	_, err := q.Exec(ctx, `update notifications set read_at=now() where user_id=$1 and read_at is null and id = any($2)`, userID, ids)
	return err
}

func (Repository) MarkReadUpTo(ctx context.Context, q db.DBTX, userID uuid.UUID, upTo time.Time) error {
	_, err := q.Exec(ctx, `update notifications set read_at=now() where user_id=$1 and read_at is null and created_at <= $2`, userID, upTo)
	return err
}

func (Repository) Cleanup(ctx context.Context, q db.DBTX) error {
	_, err := q.Exec(ctx, `delete from notifications where created_at < now() - interval '90 days'`)
	return err
}

type group struct{ UserID, DocID uuid.UUID }

// leaseTime: bản chạy bị giết giữa chừng thì sau khoảng này bản khác được gửi lại. Phải dài hơn một lượt gửi.
const leaseTime = time.Minute

// pending là dòng còn email phải gửi và không bản nào đang giữ.
const pending = ` email_done_at is null and (email_claimed_until is null or email_claimed_until < now()) `

// Groups trả về các nhóm (người nhận, tài liệu) còn email chưa gửi. all=false chỉ lấy nhóm đến hạn:
// bản mới nhất đã chờ đủ delay, hoặc bản cũ nhất đã chờ đủ 5*delay.
func (Repository) Groups(ctx context.Context, q db.DBTX, delay time.Duration, all bool) ([]group, error) {
	sql := `select user_id, document_id from notifications where` + pending + `group by user_id, document_id`
	args := []any{}
	if !all {
		sql += ` having max(email_after) <= now() - make_interval(secs => $1::float8)
			or min(email_after) <= now() - make_interval(secs => $2::float8)`
		args = append(args, delay.Seconds(), (5 * delay).Seconds())
	}
	rows, err := q.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []group
	for rows.Next() {
		var g group
		if err := rows.Scan(&g.UserID, &g.DocID); err != nil {
			return nil, err
		}
		out = append(out, g)
	}
	return out, rows.Err()
}

// Claim giữ việc đến until; hai bản chạy chồng nhau không nhận trùng. until cũng là dấu nhận của lượt này:
// Done và Release chỉ đụng dòng còn mang nó, nên không đè lên lượt sau hay lên dòng vừa được RecordComment đặt lại.
func (Repository) Claim(ctx context.Context, q db.DBTX, g group) (ids []uuid.UUID, until time.Time, err error) {
	rows, err := q.Query(ctx, `update notifications set email_claimed_until=now() + make_interval(secs => $3::float8), email_tries=email_tries+1
		where user_id=$1 and document_id=$2 and`+pending+`returning id, email_claimed_until`, g.UserID, g.DocID, leaseTime.Seconds())
	if err != nil {
		return nil, until, err
	}
	defer rows.Close()
	for rows.Next() {
		var id uuid.UUID
		if err := rows.Scan(&id, &until); err != nil {
			return nil, until, err
		}
		ids = append(ids, id)
	}
	return ids, until, rows.Err()
}

// Done đánh dấu đã gửi (hoặc không cần gửi).
func (Repository) Done(ctx context.Context, q db.DBTX, ids []uuid.UUID, until time.Time) error {
	_, err := q.Exec(ctx, `update notifications set email_done_at=now() where id = any($1) and email_claimed_until=$2`, ids, until)
	return err
}

// Release trả việc lại hàng chờ sau lỗi gửi, lùi mốc chờ delay*2^tries; dòng đủ 5 lần thì bỏ. Trả về số dòng bị bỏ.
func (Repository) Release(ctx context.Context, q db.DBTX, ids []uuid.UUID, until time.Time, delay time.Duration) (gave int64, err error) {
	err = q.QueryRow(ctx, `with r as (
		update notifications set email_claimed_until=null,
			email_done_at=case when email_tries >= 5 then now() end,
			email_after=now() + make_interval(secs => $3::float8 * power(2::float8, email_tries::float8))
		where id = any($1) and email_claimed_until=$2 returning email_done_at)
		select count(email_done_at) from r`, ids, until, delay.Seconds()).Scan(&gave)
	return gave, err
}

type mailRow struct {
	Email       string
	Kind        Kind
	ProjectID   uuid.UUID
	ProjectName string
	DocID       uuid.UUID
	DocTitle    string
	ThreadID    *uuid.UUID
	Version     *int
	ActorName   *string
	Body        string
	Quote       string
	Suggestion  *string // chỉ có ở comment mở một đề xuất sửa
}

// MailRows đọc nội dung email của các dòng đã nhận: bỏ dòng đã đọc, người đã tắt email, comment bị xoá, người đã rời project.
func (Repository) MailRows(ctx context.Context, q db.DBTX, ids []uuid.UUID) ([]mailRow, error) {
	rows, err := q.Query(ctx, `select r.email, n.kind, p.id, case when m.user_id is null then '' else p.name end, d.id, d.title, t.id, v.number, a.name,
		coalesce(c.body, ''), coalesce(t.anchor->>'exact', ''),
		case when n.kind='thread' or c.body='' then t.suggestion end`+visibleFrom+`join users r on r.id=n.user_id
		where n.id = any($1) and n.read_at is null and coalesce(m.email_enabled, true) and`+visibleWhere+`order by n.created_at, n.id`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []mailRow
	for rows.Next() {
		var r mailRow
		if err := rows.Scan(&r.Email, &r.Kind, &r.ProjectID, &r.ProjectName, &r.DocID, &r.DocTitle, &r.ThreadID,
			&r.Version, &r.ActorName, &r.Body, &r.Quote, &r.Suggestion); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}
