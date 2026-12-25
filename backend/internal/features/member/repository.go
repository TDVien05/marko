package member

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"marko/internal/platform/db"
)

type Repository struct{}

func (Repository) Role(ctx context.Context, q db.DBTX, projectID, userID uuid.UUID) (Role, bool, error) {
	var role Role
	err := q.QueryRow(ctx, `select role from memberships where project_id=$1 and user_id=$2`, projectID, userID).Scan(&role)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", false, nil
	}
	return role, err == nil, err
}

// LockProject khoá dòng projects; false nếu project không tồn tại.
func (Repository) LockProject(ctx context.Context, q db.DBTX, projectID uuid.UUID) (bool, error) {
	var x int
	err := q.QueryRow(ctx, `select 1 from projects where id=$1 for update`, projectID).Scan(&x)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}

func (Repository) CountAdmins(ctx context.Context, q db.DBTX, projectID uuid.UUID) (int, error) {
	var n int
	err := q.QueryRow(ctx, `select count(*) from memberships where project_id=$1 and role='admin'`, projectID).Scan(&n)
	return n, err
}

// Add tạo membership; nếu đã có thì giữ nguyên vai trò hiện tại.
func (Repository) Add(ctx context.Context, q db.DBTX, projectID, userID uuid.UUID, role Role) error {
	_, err := q.Exec(ctx, `insert into memberships (project_id,user_id,role) values ($1,$2,$3)
		on conflict (project_id,user_id) do nothing`, projectID, userID, role)
	return err
}

func (Repository) SetRole(ctx context.Context, q db.DBTX, projectID, userID uuid.UUID, role Role) error {
	_, err := q.Exec(ctx, `update memberships set role=$3 where project_id=$1 and user_id=$2`, projectID, userID, role)
	return err
}

func (Repository) Delete(ctx context.Context, q db.DBTX, projectID, userID uuid.UUID) error {
	_, err := q.Exec(ctx, `delete from memberships where project_id=$1 and user_id=$2`, projectID, userID)
	return err
}

func (Repository) SetEmailEnabled(ctx context.Context, q db.DBTX, projectID, userID uuid.UUID, on bool) error {
	_, err := q.Exec(ctx, `update memberships set email_enabled=$3 where project_id=$1 and user_id=$2`, projectID, userID, on)
	return err
}

const memberSelect = `select u.id, u.name, u.avatar_url, u.email, m.role, m.joined_at
	from memberships m join users u on u.id=m.user_id where m.project_id=$1`

func scanMember(row pgx.Row) (MemberInfo, error) {
	var m MemberInfo
	err := row.Scan(&m.ID, &m.Name, &m.AvatarURL, &m.Email, &m.Role, &m.JoinedAt)
	m.JoinedAt = m.JoinedAt.UTC()
	return m, err
}

func (Repository) List(ctx context.Context, q db.DBTX, projectID uuid.UUID) ([]MemberInfo, error) {
	rows, err := q.Query(ctx, memberSelect+` order by m.role, lower(u.name), u.id`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []MemberInfo{}
	for rows.Next() {
		m, err := scanMember(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func (Repository) Get(ctx context.Context, q db.DBTX, projectID, userID uuid.UUID) (MemberInfo, error) {
	return scanMember(q.QueryRow(ctx, memberSelect+` and m.user_id=$2`, projectID, userID))
}

// LockProjectsOf khoá mọi project của user theo thứ tự id (cùng thứ tự khoá "project trước" ở mọi nơi), gồm cả project
// mà user không là thành viên nhưng có dữ liệu bị cascade hoặc đặt về null khi xoá tài khoản (lời mời tài liệu, comment,
// version): thiếu bước này, xoá tài khoản và trả lời comment cùng lúc có thể deadlock.
func (Repository) LockProjectsOf(ctx context.Context, q db.DBTX, userID uuid.UUID) error {
	rows, err := q.Query(ctx, `select p.id from projects p where p.created_by = $1 or p.id in (
			select project_id from memberships where user_id = $1
			union select project_id from documents where created_by = $1
			union select d.project_id from documents d join document_shares s on s.document_id = d.id
				where s.invited_by = $1 or s.email = (select email from users where id = $1)
			union select d.project_id from documents d join document_versions v on v.document_id = d.id where v.uploaded_by = $1
			union select d.project_id from documents d join threads t on t.document_id = d.id where t.resolved_by = $1
			union select d.project_id from documents d join threads t on t.document_id = d.id
				join comments c on c.thread_id = t.id where c.author_id = $1
		) order by p.id for update of p`, userID)
	if err != nil {
		return err
	}
	rows.Close()
	return rows.Err()
}

// SoleAdmin trả về các project mà user là admin duy nhất: blocking nếu còn thành viên khác, deleting nếu chỉ có mình user.
func (Repository) SoleAdmin(ctx context.Context, q db.DBTX, userID uuid.UUID) (blocking, deleting []ProjectRef, err error) {
	rows, err := q.Query(ctx, `select p.id, p.name,
			exists(select 1 from memberships o where o.project_id=p.id and o.user_id<>$1)
		from memberships m join projects p on p.id=m.project_id
		where m.user_id=$1 and m.role='admin'
			and not exists(select 1 from memberships a where a.project_id=p.id and a.role='admin' and a.user_id<>$1)
		order by lower(p.name), p.id`, userID)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	blocking, deleting = []ProjectRef{}, []ProjectRef{}
	for rows.Next() {
		var r ProjectRef
		var others bool
		if err := rows.Scan(&r.ID, &r.Name, &others); err != nil {
			return nil, nil, err
		}
		if others {
			blocking = append(blocking, r)
		} else {
			deleting = append(deleting, r)
		}
	}
	return blocking, deleting, rows.Err()
}
