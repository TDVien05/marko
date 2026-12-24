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

func (Repository) ProjectOfDoc(ctx context.Context, q db.DBTX, docID uuid.UUID) (uuid.UUID, bool, error) {
	var pid uuid.UUID
	err := q.QueryRow(ctx, `select project_id from documents where id=$1`, docID).Scan(&pid)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, false, nil
	}
	return pid, err == nil, err
}

func (Repository) VersionRef(ctx context.Context, q db.DBTX, id uuid.UUID) (*versionRef, error) {
	var r versionRef
	err := q.QueryRow(ctx, `select v.id, v.document_id, d.project_id, d.format, v.filename, v.number
		from document_versions v join documents d on d.id=v.document_id where v.id=$1`, id).
		Scan(&r.ID, &r.DocID, &r.ProjectID, &r.Format, &r.Filename, &r.Number)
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
