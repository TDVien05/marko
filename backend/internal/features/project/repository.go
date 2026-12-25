package project

import (
	"context"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"marko/internal/platform/db"
)

type Repository struct{}

const selectProject = `select p.id, p.name, p.description, m.role, m.email_enabled,
	(select count(*) from memberships x where x.project_id=p.id),
	(select count(*) from documents d where d.project_id=p.id),
	p.updated_at
	from projects p join memberships m on m.project_id=p.id and m.user_id=$1`

func scan(row pgx.Row) (Project, error) {
	var p Project
	err := row.Scan(&p.ID, &p.Name, &p.Description, &p.Role, &p.EmailEnabled, &p.MemberCount, &p.DocumentCount, &p.UpdatedAt)
	p.UpdatedAt = p.UpdatedAt.UTC()
	return p, err
}

func (Repository) Insert(ctx context.Context, q db.DBTX, id uuid.UUID, name, desc string, by uuid.UUID) error {
	_, err := q.Exec(ctx, `insert into projects (id,name,description,created_by) values ($1,$2,$3,$4)`, id, name, desc, by)
	return err
}

func (Repository) Get(ctx context.Context, q db.DBTX, userID, projectID uuid.UUID) (Project, error) {
	return scan(q.QueryRow(ctx, selectProject+` where p.id=$2`, userID, projectID))
}

func (Repository) List(ctx context.Context, q db.DBTX, userID uuid.UUID) ([]Project, error) {
	rows, err := q.Query(ctx, selectProject+` order by p.updated_at desc, p.id`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Project{}
	for rows.Next() {
		p, err := scan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (Repository) Update(ctx context.Context, q db.DBTX, id uuid.UUID, name, desc *string) error {
	_, err := q.Exec(ctx, `update projects set name=coalesce($2,name), description=coalesce($3,description), updated_at=now() where id=$1`,
		id, name, desc)
	return err
}

func (Repository) Name(ctx context.Context, q db.DBTX, id uuid.UUID) (string, error) {
	var n string
	err := q.QueryRow(ctx, `select name from projects where id=$1`, id).Scan(&n)
	return n, err
}

func (Repository) Delete(ctx context.Context, q db.DBTX, id uuid.UUID) error {
	_, err := q.Exec(ctx, `delete from projects where id=$1`, id)
	return err
}

func (Repository) Touch(ctx context.Context, q db.DBTX, id uuid.UUID) error {
	_, err := q.Exec(ctx, `update projects set updated_at=now() where id=$1`, id)
	return err
}

func (Repository) Purge(ctx context.Context, q db.DBTX, ids []uuid.UUID) error {
	_, err := q.Exec(ctx, `delete from projects where id = any($1)`, ids)
	return err
}
