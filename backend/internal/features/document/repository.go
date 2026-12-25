package document

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"marko/internal/features/member"
	"marko/internal/platform/db"
)

type Repository struct{}

const docSelect = `select d.id, d.project_id, d.title, d.format,
	(select count(*) from threads t where t.document_id=d.id and t.resolved_at is null),
	v.number, u.id, u.name, u.avatar_url, v.created_at
	from documents d
	join lateral (select number, uploaded_by, created_at from document_versions
	              where document_id=d.id order by number desc limit 1) v on true
	left join users u on u.id=v.uploaded_by`

func scanDoc(row pgx.Row) (Doc, error) {
	var d Doc
	var uid *uuid.UUID
	var uname, uavatar *string
	err := row.Scan(&d.ID, &d.ProjectID, &d.Title, &d.Format, &d.OpenThreadCount, &d.LatestVersion, &uid, &uname, &uavatar, &d.UpdatedAt)
	d.UpdatedBy = member.NewPerson(uid, uname, uavatar)
	d.UpdatedAt = d.UpdatedAt.UTC()
	return d, err
}

func (Repository) ListDocs(ctx context.Context, q db.DBTX, pid uuid.UUID) ([]Doc, error) {
	rows, err := q.Query(ctx, docSelect+` where d.project_id=$1 order by v.created_at desc, d.id`, pid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Doc{}
	for rows.Next() {
		d, err := scanDoc(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

func (Repository) GetDoc(ctx context.Context, q db.DBTX, id uuid.UUID) (Doc, error) {
	return scanDoc(q.QueryRow(ctx, docSelect+` where d.id=$1`, id))
}

const versionSelect = `select v.id, v.number, v.filename, u.id, u.name, u.avatar_url, v.created_at
	from document_versions v left join users u on u.id=v.uploaded_by`

func scanVersion(row pgx.Row) (Version, error) {
	var v Version
	var uid *uuid.UUID
	var uname, uavatar *string
	err := row.Scan(&v.ID, &v.Number, &v.Filename, &uid, &uname, &uavatar, &v.CreatedAt)
	v.UploadedBy = member.NewPerson(uid, uname, uavatar)
	v.CreatedAt = v.CreatedAt.UTC()
	return v, err
}

func (Repository) ListVersions(ctx context.Context, q db.DBTX, docID uuid.UUID) ([]Version, error) {
	rows, err := q.Query(ctx, versionSelect+` where v.document_id=$1 order by v.number desc`, docID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Version{}
	for rows.Next() {
		v, err := scanVersion(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

func (Repository) GetVersion(ctx context.Context, q db.DBTX, id uuid.UUID) (Version, error) {
	return scanVersion(q.QueryRow(ctx, versionSelect+` where v.id=$1`, id))
}

// Access: found=false khi tài liệu không tồn tại. actor là uuid.Nil với khách.
func (Repository) Access(ctx context.Context, q db.DBTX, actor, docID uuid.UUID) (a Access, found bool, err error) {
	err = q.QueryRow(ctx, `select d.project_id, p.name, d.link_role, document_role(d.id, $2), m.user_id is not null,
			coalesce(m.role = 'admin', false) or exists (
				select 1 from document_shares s join users u on u.email = s.email
				where s.document_id = d.id and u.id = $2 and s.role = 'editor')
		from documents d join projects p on p.id = d.project_id
		left join memberships m on m.project_id = d.project_id and m.user_id = $2
		where d.id = $1`, docID, actor).Scan(&a.ProjectID, &a.ProjectName, &a.LinkRole, &a.Role, &a.Member, &a.CanShare)
	if errors.Is(err, pgx.ErrNoRows) {
		return a, false, nil
	}
	return a, err == nil, err
}

func (Repository) VersionRef(ctx context.Context, q db.DBTX, id uuid.UUID) (*versionRef, error) {
	var r versionRef
	err := q.QueryRow(ctx, `select v.id, v.document_id, d.project_id, d.format, v.filename, v.number,
			v.number = (select max(number) from document_versions where document_id = v.document_id)
		from document_versions v join documents d on d.id=v.document_id where v.id=$1`, id).
		Scan(&r.ID, &r.DocID, &r.ProjectID, &r.Format, &r.Filename, &r.Number, &r.Latest)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return &r, err
}

func (Repository) Content(ctx context.Context, q db.DBTX, versionID uuid.UUID) (string, error) {
	var c string
	err := q.QueryRow(ctx, `select content from document_versions where id=$1`, versionID).Scan(&c)
	return c, err
}

func (Repository) VersionInDoc(ctx context.Context, q db.DBTX, docID, versionID uuid.UUID) (bool, error) {
	var ok bool
	err := q.QueryRow(ctx, `select exists(select 1 from document_versions where id=$1 and document_id=$2)`, versionID, docID).Scan(&ok)
	return ok, err
}

func (Repository) InsertDoc(ctx context.Context, q db.DBTX, id, pid uuid.UUID, title, format string, by uuid.UUID) error {
	_, err := q.Exec(ctx, `insert into documents (id,project_id,title,format,created_by) values ($1,$2,$3,$4,$5)`, id, pid, title, format, by)
	return err
}

func (Repository) InsertVersion(ctx context.Context, q db.DBTX, id, docID uuid.UUID, number int, filename, content string, by uuid.UUID) error {
	_, err := q.Exec(ctx, `insert into document_versions (id,document_id,number,filename,content,uploaded_by) values ($1,$2,$3,$4,$5,$6)`,
		id, docID, number, filename, content, by)
	return err
}

// LockDoc khoá dòng documents trước khi cấp số version; found=false nếu tài liệu đã bị xoá.
func (Repository) LockDoc(ctx context.Context, q db.DBTX, id uuid.UUID) (format string, found bool, err error) {
	err = q.QueryRow(ctx, `select format from documents where id=$1 for update`, id).Scan(&format)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", false, nil
	}
	return format, err == nil, err
}

func (Repository) NextNumber(ctx context.Context, q db.DBTX, docID uuid.UUID) (int, error) {
	var n int
	err := q.QueryRow(ctx, `select coalesce(max(number),0)+1 from document_versions where document_id=$1`, docID).Scan(&n)
	return n, err
}

// LatestIs trả ID version mới nhất và nội dung của nó có đúng bằng content không.
func (Repository) LatestIs(ctx context.Context, q db.DBTX, docID uuid.UUID, content string) (id uuid.UUID, same bool, err error) {
	err = q.QueryRow(ctx, `select id, content=$2 from document_versions where document_id=$1 order by number desc limit 1`, docID, content).Scan(&id, &same)
	return
}

func (Repository) TouchDoc(ctx context.Context, q db.DBTX, id uuid.UUID) error {
	_, err := q.Exec(ctx, `update documents set updated_at=now() where id=$1`, id)
	return err
}

func (Repository) Rename(ctx context.Context, q db.DBTX, id uuid.UUID, title string) error {
	_, err := q.Exec(ctx, `update documents set title=$2, updated_at=now() where id=$1`, id, title)
	return err
}

func (Repository) Delete(ctx context.Context, q db.DBTX, id uuid.UUID) error {
	_, err := q.Exec(ctx, `delete from documents where id=$1`, id)
	return err
}

// Images trả ảnh hiệu lực (theo khoá tên) của version `upto`, không đọc data.
func (Repository) Images(ctx context.Context, q db.DBTX, docID uuid.UUID, upto int) (map[string]imageMeta, error) {
	rows, err := q.Query(ctx, `select distinct on (name) name, id, version_number, octet_length(data) from document_images
		where document_id=$1 and version_number<=$2 order by name, version_number desc`, docID, upto)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]imageMeta{}
	for rows.Next() {
		var name string
		var m imageMeta
		if err := rows.Scan(&name, &m.ID, &m.Version, &m.Size); err != nil {
			return nil, err
		}
		out[name] = m
	}
	return out, rows.Err()
}

func (Repository) ImageData(ctx context.Context, q db.DBTX, docID uuid.UUID, name string, version int) (contentType string, data []byte, err error) {
	err = q.QueryRow(ctx, `select content_type, data from document_images where document_id=$1 and name=$2 and version_number=$3`,
		docID, name, version).Scan(&contentType, &data)
	return
}

func (Repository) UpsertImage(ctx context.Context, q db.DBTX, id, docID uuid.UUID, version int, name, contentType string, data []byte) error {
	_, err := q.Exec(ctx, `insert into document_images (id,document_id,version_number,name,content_type,data) values ($1,$2,$3,$4,$5,$6)
		on conflict (document_id,name,version_number) do update
		set id=excluded.id, content_type=excluded.content_type, data=excluded.data, created_at=now()`,
		id, docID, version, name, contentType, data)
	return err
}

// Latest trả version mới nhất của tài liệu cùng định dạng.
func (Repository) Latest(ctx context.Context, q db.DBTX, docID uuid.UUID) (format string, number int, content string, err error) {
	err = q.QueryRow(ctx, `select d.format, v.number, v.content from documents d
		join document_versions v on v.document_id=d.id where d.id=$1 order by v.number desc limit 1`, docID).Scan(&format, &number, &content)
	return
}

// ProjectRole trả vai trò từ project của email này trên tài liệu (4 admin, 2 member, 0 không phải thành viên hoặc chưa có tài khoản).
func (Repository) ProjectRole(ctx context.Context, q db.DBTX, docID uuid.UUID, email string) (int, error) {
	var n int
	err := q.QueryRow(ctx, `select coalesce(max(case m.role when 'admin' then 4 else 2 end), 0)
		from documents d join users u on u.email=$2
		join memberships m on m.project_id=d.project_id and m.user_id=u.id where d.id=$1`, docID, email).Scan(&n)
	return n, err
}

func (Repository) Title(ctx context.Context, q db.DBTX, docID uuid.UUID) (string, error) {
	var t string
	err := q.QueryRow(ctx, `select title from documents where id=$1`, docID).Scan(&t)
	return t, err
}

func (Repository) UpsertShare(ctx context.Context, q db.DBTX, docID uuid.UUID, email, role string, by uuid.UUID) error {
	_, err := q.Exec(ctx, `insert into document_shares (document_id,email,role,invited_by) values ($1,$2,$3,$4)
		on conflict (document_id,email) do update set role=excluded.role, invited_by=excluded.invited_by, send_failed=false`,
		docID, email, role, by)
	return err
}

func (Repository) SetSendFailed(ctx context.Context, q db.DBTX, docID uuid.UUID, email string) error {
	_, err := q.Exec(ctx, `update document_shares set send_failed=true where document_id=$1 and email=$2`, docID, email)
	return err
}

// SetShareRole: false khi email không có trong danh sách.
func (Repository) SetShareRole(ctx context.Context, q db.DBTX, docID uuid.UUID, email, role string) (bool, error) {
	tag, err := q.Exec(ctx, `update document_shares set role=$3 where document_id=$1 and email=$2`, docID, email, role)
	return tag.RowsAffected() == 1, err
}

func (Repository) DeleteShare(ctx context.Context, q db.DBTX, docID uuid.UUID, email string) error {
	_, err := q.Exec(ctx, `delete from document_shares where document_id=$1 and email=$2`, docID, email)
	return err
}

func (Repository) SetLinkRole(ctx context.Context, q db.DBTX, docID uuid.UUID, role string) error {
	_, err := q.Exec(ctx, `update documents set link_role=$2 where id=$1`, docID, role)
	return err
}

func (Repository) DeleteSharesByEmail(ctx context.Context, q db.DBTX, email string) error {
	_, err := q.Exec(ctx, `delete from document_shares where email=$1`, email)
	return err
}

func (Repository) Shares(ctx context.Context, q db.DBTX, docID uuid.UUID) ([]Share, error) {
	rows, err := q.Query(ctx, `select s.email, s.role, u.id, u.name, u.avatar_url, s.send_failed, s.created_at
		from document_shares s left join users u on u.email=s.email where s.document_id=$1 order by s.created_at, s.email`, docID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Share{}
	for rows.Next() {
		var s Share
		var uid *uuid.UUID
		var name, avatar *string
		if err := rows.Scan(&s.Email, &s.Role, &uid, &name, &avatar, &s.SendFailed, &s.CreatedAt); err != nil {
			return nil, err
		}
		s.Person = member.NewPerson(uid, name, avatar)
		s.CreatedAt = s.CreatedAt.UTC()
		out = append(out, s)
	}
	return out, rows.Err()
}

// ProjectMembers: thành viên project của tài liệu, không có email.
func (Repository) ProjectMembers(ctx context.Context, q db.DBTX, docID uuid.UUID) ([]SharingMember, error) {
	rows, err := q.Query(ctx, `select u.id, u.name, u.avatar_url, case m.role when 'admin' then 'owner' else 'commenter' end
		from documents d join memberships m on m.project_id=d.project_id join users u on u.id=m.user_id
		where d.id=$1 order by m.role, lower(u.name), u.id`, docID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SharingMember{}
	for rows.Next() {
		var m SharingMember
		if err := rows.Scan(&m.ID, &m.Name, &m.AvatarURL, &m.Role); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// mentionable: người có vai trò thực >= commenter, gồm thành viên project và người được mời đã có tài khoản.
const mentionable = `select u.id, u.name, u.avatar_url from (
		select m.user_id as id from memberships m join documents d on d.project_id = m.project_id where d.id = $1
		union
		select x.id from document_shares s join users x on x.email = s.email where s.document_id = $1
	) c join users u on u.id = c.id
	where document_role($1, u.id) >= 2`

func (Repository) People(ctx context.Context, q db.DBTX, docID uuid.UUID) ([]member.Person, error) {
	rows, err := q.Query(ctx, mentionable+` order by u.name, u.id`, docID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []member.Person{}
	for rows.Next() {
		var p member.Person
		if err := rows.Scan(&p.ID, &p.Name, &p.AvatarURL); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (Repository) FilterPeople(ctx context.Context, q db.DBTX, docID uuid.UUID, ids []uuid.UUID) ([]uuid.UUID, error) {
	rows, err := q.Query(ctx, mentionable+` and u.id = any($2)`, docID, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		var name string
		var avatar *string
		if err := rows.Scan(&id, &name, &avatar); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

// Shared: tài liệu được mời đích danh tới tài khoản này, bỏ tài liệu của project mà họ là thành viên.
func (Repository) Shared(ctx context.Context, q db.DBTX, userID uuid.UUID) ([]SharedDoc, error) {
	rows, err := q.Query(ctx, `select d.id, d.project_id, d.title, d.format, document_role(d.id, me.id), i.id, i.name, i.avatar_url, s.created_at, d.updated_at
		from users me join document_shares s on s.email=me.email join documents d on d.id=s.document_id
		left join users i on i.id=s.invited_by
		where me.id=$1 and not exists (select 1 from memberships m where m.project_id=d.project_id and m.user_id=me.id)
		order by s.created_at desc, d.id`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SharedDoc{}
	for rows.Next() {
		var d SharedDoc
		var uid *uuid.UUID
		var name, avatar *string
		if err := rows.Scan(&d.ID, &d.ProjectID, &d.Title, &d.Format, &d.Role, &uid, &name, &avatar, &d.SharedAt, &d.UpdatedAt); err != nil {
			return nil, err
		}
		d.SharedBy = member.NewPerson(uid, name, avatar)
		d.SharedAt, d.UpdatedAt = d.SharedAt.UTC(), d.UpdatedAt.UTC()
		out = append(out, d)
	}
	return out, rows.Err()
}
