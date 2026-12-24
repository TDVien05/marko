package notification

import (
	"context"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"marko/internal/platform/db"
)

type Repository struct{}

type Recipient struct {
	ID    uuid.UUID
	Email string
	Name  string
}

func ids(rows pgx.Rows, err error) ([]uuid.UUID, error) {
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

// Participants: tác giả các comment còn nội dung của thread (trừ comment mới).
func (Repository) Participants(ctx context.Context, q db.DBTX, threadID, exceptComment uuid.UUID) ([]uuid.UUID, error) {
	return ids(q.Query(ctx, `select distinct author_id from comments
		where thread_id=$1 and id<>$2 and deleted_at is null and author_id is not null`, threadID, exceptComment))
}

func (Repository) Uploaders(ctx context.Context, q db.DBTX, docID uuid.UUID) ([]uuid.UUID, error) {
	return ids(q.Query(ctx, `select distinct uploaded_by from document_versions where document_id=$1 and uploaded_by is not null`, docID))
}

// Recipients giữ lại thành viên hiện tại còn bật email, trừ người thực hiện.
func (Repository) Recipients(ctx context.Context, q db.DBTX, projectID uuid.UUID, candidates []uuid.UUID, actor uuid.UUID) ([]Recipient, error) {
	rows, err := q.Query(ctx, `select u.id, u.email, u.name from memberships m join users u on u.id=m.user_id
		where m.project_id=$1 and m.email_enabled and m.user_id = any($2) and m.user_id <> $3`, projectID, candidates, actor)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Recipient
	for rows.Next() {
		var r Recipient
		if err := rows.Scan(&r.ID, &r.Email, &r.Name); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (Repository) Info(ctx context.Context, q db.DBTX, projectID, docID uuid.UUID) (projectName, docTitle string, err error) {
	err = q.QueryRow(ctx, `select p.name, d.title from projects p, documents d where p.id=$1 and d.id=$2`, projectID, docID).Scan(&projectName, &docTitle)
	return
}
