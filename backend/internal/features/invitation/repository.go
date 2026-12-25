package invitation

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"marko/internal/features/member"
	"marko/internal/platform/db"
)

type Repository struct{}

const selectRec = `select i.id, i.project_id, p.name, i.email, i.role, i.invited_by, u.name, u.avatar_url,
	i.expires_at, i.accepted_at, i.send_failed, i.declined_at is not null, i.created_at
	from invitations i join projects p on p.id=i.project_id left join users u on u.id=i.invited_by`

func scan(row pgx.Row) (record, error) {
	var r record
	var by *uuid.UUID
	var avatar *string
	err := row.Scan(&r.ID, &r.ProjectID, &r.ProjectName, &r.Email, &r.Role, &by, &r.InviterName, &avatar,
		&r.ExpiresAt, &r.AcceptedAt, &r.SendFailed, &r.Declined, &r.CreatedAt)
	if err != nil {
		return r, err
	}
	r.InvitedBy = member.NewPerson(by, r.InviterName, avatar)
	r.ExpiresAt, r.CreatedAt = r.ExpiresAt.UTC(), r.CreatedAt.UTC()
	r.Expired = !r.ExpiresAt.After(time.Now())
	return r, nil
}

func one(row pgx.Row) (*record, error) {
	r, err := scan(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return &r, err
}

// Upsert: mỗi email chỉ có một lời mời chưa nhận trong project; mời lại = gửi lại.
func (Repository) Upsert(ctx context.Context, q db.DBTX, pid uuid.UUID, email string, role member.Role, hash string, by uuid.UUID, expires time.Time) (uuid.UUID, error) {
	var id uuid.UUID
	err := q.QueryRow(ctx, `insert into invitations (id,project_id,email,role,token_hash,invited_by,expires_at)
		values ($1,$2,$3,$4,$5,$6,$7)
		on conflict (project_id,email) where accepted_at is null do update
		set role=excluded.role, token_hash=excluded.token_hash, invited_by=excluded.invited_by,
		    expires_at=excluded.expires_at, send_failed=false, declined_at=null, created_at=now()
		returning id`, uuid.New(), pid, email, role, hash, by, expires).Scan(&id)
	return id, err
}

func (Repository) IsMemberEmail(ctx context.Context, q db.DBTX, pid uuid.UUID, email string) (bool, error) {
	var ok bool
	err := q.QueryRow(ctx, `select exists(select 1 from memberships m join users u on u.id=m.user_id
		where m.project_id=$1 and u.email=$2)`, pid, email).Scan(&ok)
	return ok, err
}

func (Repository) ListPending(ctx context.Context, q db.DBTX, pid uuid.UUID) ([]Invitation, error) {
	rows, err := q.Query(ctx, selectRec+` where i.project_id=$1 and i.accepted_at is null order by i.created_at desc, i.id`, pid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Invitation{}
	for rows.Next() {
		r, err := scan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, r.Invitation)
	}
	return out, rows.Err()
}

func (Repository) ByID(ctx context.Context, q db.DBTX, id uuid.UUID) (*record, error) {
	return one(q.QueryRow(ctx, selectRec+` where i.id=$1 and i.accepted_at is null`, id))
}

func (Repository) ByHash(ctx context.Context, q db.DBTX, hash string, lock bool) (*record, error) {
	sql := selectRec + ` where i.token_hash=$1`
	if lock {
		sql += ` for update of i`
	}
	return one(q.QueryRow(ctx, sql, hash))
}

func (Repository) Reissue(ctx context.Context, q db.DBTX, id uuid.UUID, hash string, by uuid.UUID, expires time.Time) error {
	_, err := q.Exec(ctx, `update invitations set token_hash=$2, invited_by=$3, expires_at=$4, send_failed=false, declined_at=null, created_at=now() where id=$1`,
		id, hash, by, expires)
	return err
}

func (Repository) SetSendFailed(ctx context.Context, q db.DBTX, id uuid.UUID, failed bool) error {
	_, err := q.Exec(ctx, `update invitations set send_failed=$2 where id=$1`, id, failed)
	return err
}

func (Repository) MarkAccepted(ctx context.Context, q db.DBTX, id uuid.UUID) error {
	_, err := q.Exec(ctx, `update invitations set accepted_at=now() where id=$1`, id)
	return err
}

func (Repository) MarkDeclined(ctx context.Context, q db.DBTX, id uuid.UUID) error {
	_, err := q.Exec(ctx, `update invitations set declined_at=now() where id=$1`, id)
	return err
}

func (Repository) Delete(ctx context.Context, q db.DBTX, id uuid.UUID) error {
	_, err := q.Exec(ctx, `delete from invitations where id=$1`, id)
	return err
}

// ListFor: lời mời còn hạn, chưa nhận, chưa từ chối, gửi tới đúng email.
func (Repository) ListFor(ctx context.Context, q db.DBTX, email string) ([]MyInvitation, error) {
	rows, err := q.Query(ctx, `select i.id, p.name, u.name, i.role, i.expires_at
		from invitations i join projects p on p.id=i.project_id left join users u on u.id=i.invited_by
		where i.email=$1 and i.accepted_at is null and i.declined_at is null and i.expires_at > now()
		order by i.created_at desc, i.id`, email)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []MyInvitation{}
	for rows.Next() {
		var m MyInvitation
		if err := rows.Scan(&m.ID, &m.ProjectName, &m.InviterName, &m.Role, &m.ExpiresAt); err != nil {
			return nil, err
		}
		m.ExpiresAt = m.ExpiresAt.UTC()
		out = append(out, m)
	}
	return out, rows.Err()
}

// ByIDForEmail khoá và trả lời mời (kể cả đã nhận, đã từ chối) theo id và email; nil nếu không có hoặc gửi cho email khác.
func (Repository) ByIDForEmail(ctx context.Context, q db.DBTX, id uuid.UUID, email string) (*record, error) {
	return one(q.QueryRow(ctx, selectRec+` where i.id=$1 and i.email=$2 for update of i`, id, email))
}

// DeleteByEmail xoá mọi lời mời gửi tới email, kể cả đã nhận (xoá tài khoản).
func (Repository) DeleteByEmail(ctx context.Context, q db.DBTX, email string) error {
	_, err := q.Exec(ctx, `delete from invitations where email=$1`, email)
	return err
}
