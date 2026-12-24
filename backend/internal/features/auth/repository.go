package auth

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"marko/internal/platform/db"
)

type Repository struct{}

func (Repository) InsertLoginToken(ctx context.Context, q db.DBTX, hash, email, next string, expires time.Time) error {
	_, err := q.Exec(ctx, `insert into login_tokens (token_hash,email,next,expires_at) values ($1,$2,$3,$4)`, hash, email, next, expires)
	return err
}

// ConsumeLoginToken xoá và trả về token trong một câu lệnh: dùng một lần dù nhiều request đồng thời.
func (Repository) ConsumeLoginToken(ctx context.Context, q db.DBTX, hash string) (email, next string, ok bool, err error) {
	err = q.QueryRow(ctx, `delete from login_tokens where token_hash=$1 and expires_at > now() returning email, next`, hash).Scan(&email, &next)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", false, nil
	}
	return email, next, err == nil, err
}

func (Repository) UserByEmail(ctx context.Context, q db.DBTX, email string) (*User, error) {
	var u User
	err := q.QueryRow(ctx, `select id,email,name,avatar_url from users where email=$1`, email).Scan(&u.ID, &u.Email, &u.Name, &u.AvatarURL)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return &u, err
}

func (Repository) InsertUser(ctx context.Context, q db.DBTX, email, name string, avatar *string) error {
	_, err := q.Exec(ctx, `insert into users (id,email,name,avatar_url) values ($1,$2,$3,$4) on conflict (email) do nothing`,
		uuid.New(), email, name, avatar)
	return err
}

func (Repository) SetAvatar(ctx context.Context, q db.DBTX, id uuid.UUID, avatar string) error {
	_, err := q.Exec(ctx, `update users set avatar_url=$2 where id=$1 and avatar_url is distinct from $2`, id, avatar)
	return err
}

func (Repository) InsertSession(ctx context.Context, q db.DBTX, hash string, userID uuid.UUID) error {
	_, err := q.Exec(ctx, `insert into sessions (token_hash,user_id) values ($1,$2)`, hash, userID)
	return err
}

func (Repository) SessionUser(ctx context.Context, q db.DBTX, hash string) (*User, time.Time, error) {
	var u User
	var last time.Time
	err := q.QueryRow(ctx, `select u.id,u.email,u.name,u.avatar_url,s.last_used_at
		from sessions s join users u on u.id=s.user_id
		where s.token_hash=$1 and s.last_used_at > now() - interval '30 days'`, hash).
		Scan(&u.ID, &u.Email, &u.Name, &u.AvatarURL, &last)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, last, nil
	}
	return &u, last, err
}

func (Repository) TouchSession(ctx context.Context, q db.DBTX, hash string) error {
	_, err := q.Exec(ctx, `update sessions set last_used_at=now() where token_hash=$1`, hash)
	return err
}

func (Repository) DeleteSession(ctx context.Context, q db.DBTX, hash string) error {
	_, err := q.Exec(ctx, `delete from sessions where token_hash=$1`, hash)
	return err
}

func (Repository) Cleanup(ctx context.Context, q db.DBTX) error {
	if _, err := q.Exec(ctx, `delete from sessions where last_used_at < now() - interval '30 days'`); err != nil {
		return err
	}
	_, err := q.Exec(ctx, `delete from login_tokens where expires_at < now()`)
	return err
}

// SetName đổi tên hiển thị; nil nếu user không còn.
func (Repository) SetName(ctx context.Context, q db.DBTX, id uuid.UUID, name string) (*User, error) {
	var u User
	err := q.QueryRow(ctx, `update users set name=$2 where id=$1 returning id,email,name,avatar_url`, id, name).
		Scan(&u.ID, &u.Email, &u.Name, &u.AvatarURL)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return &u, err
}

// LockUser khoá dòng user và trả về email; ok=false nếu user không còn.
func (Repository) LockUser(ctx context.Context, q db.DBTX, id uuid.UUID) (email string, ok bool, err error) {
	err = q.QueryRow(ctx, `select email from users where id=$1 for update`, id).Scan(&email)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", false, nil
	}
	return email, err == nil, err
}

func (Repository) DeleteLoginTokensByEmail(ctx context.Context, q db.DBTX, email string) error {
	_, err := q.Exec(ctx, `delete from login_tokens where email=$1`, email)
	return err
}

func (Repository) DeleteUser(ctx context.Context, q db.DBTX, id uuid.UUID) error {
	_, err := q.Exec(ctx, `delete from users where id=$1`, id)
	return err
}
