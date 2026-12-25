package project

import (
	"context"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"marko/internal/features/member"
	"marko/internal/platform/db"
	"marko/internal/platform/httpx"
)

type Service struct {
	pool    *pgxpool.Pool
	repo    Repository
	members *member.Service
}

func NewService(pool *pgxpool.Pool, members *member.Service) *Service {
	return &Service{pool: pool, members: members}
}

func validName(s string) (string, error) {
	s = strings.TrimSpace(s)
	if n := utf8.RuneCountInString(s); n < 1 || n > 100 || strings.ContainsRune(s, 0) {
		return "", httpx.Invalid("Tên project phải có 1 đến 100 ký tự.")
	}
	return s, nil
}

func validDesc(s string) (string, error) {
	s = strings.TrimSpace(s)
	if utf8.RuneCountInString(s) > 500 || strings.ContainsRune(s, 0) {
		return "", httpx.Invalid("Mô tả tối đa 500 ký tự.")
	}
	return s, nil
}

func (s *Service) Create(ctx context.Context, actor uuid.UUID, name, desc string) (Project, error) {
	name, err := validName(name)
	if err != nil {
		return Project{}, err
	}
	if desc, err = validDesc(desc); err != nil {
		return Project{}, err
	}
	id := uuid.New()
	err = db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		if err := s.repo.Insert(ctx, tx, id, name, desc, actor); err != nil {
			return err
		}
		return s.members.Add(ctx, tx, id, actor, member.Admin)
	})
	if err != nil {
		return Project{}, err
	}
	return s.repo.Get(ctx, s.pool, actor, id)
}

func (s *Service) List(ctx context.Context, actor uuid.UUID) ([]Project, error) {
	return s.repo.List(ctx, s.pool, actor)
}

func (s *Service) Get(ctx context.Context, actor, id uuid.UUID) (Project, error) {
	if _, err := s.members.RequireMember(ctx, id, actor); err != nil {
		return Project{}, err
	}
	return s.repo.Get(ctx, s.pool, actor, id)
}

func (s *Service) Update(ctx context.Context, actor, id uuid.UUID, name, desc *string) (Project, error) {
	if err := s.members.RequireAdmin(ctx, id, actor); err != nil {
		return Project{}, err
	}
	var err error
	if name != nil {
		v, err := validName(*name)
		if err != nil {
			return Project{}, err
		}
		name = &v
	}
	if desc != nil {
		v, err := validDesc(*desc)
		if err != nil {
			return Project{}, err
		}
		desc = &v
	}
	if err = s.repo.Update(ctx, s.pool, id, name, desc); err != nil {
		return Project{}, err
	}
	return s.repo.Get(ctx, s.pool, actor, id)
}

func (s *Service) Delete(ctx context.Context, actor, id uuid.UUID, confirmName string) error {
	if err := s.members.RequireAdmin(ctx, id, actor); err != nil {
		return err
	}
	name, err := s.repo.Name(ctx, s.pool, id)
	if err != nil {
		return err
	}
	if strings.TrimSpace(confirmName) != name {
		return httpx.Invalid("Tên xác nhận không khớp với tên project.")
	}
	return s.repo.Delete(ctx, s.pool, id)
}

// Touch cập nhật updated_at trong transaction của người gọi (upload, xoá tài liệu, comment mới).
func (s *Service) Touch(ctx context.Context, q db.DBTX, id uuid.UUID) error {
	return s.repo.Touch(ctx, q, id)
}

// Purge xoá các project trong transaction của người gọi, không kiểm tra quyền (dùng khi xoá tài khoản).
func (s *Service) Purge(ctx context.Context, q db.DBTX, ids []uuid.UUID) error {
	return s.repo.Purge(ctx, q, ids)
}
