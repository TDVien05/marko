package member

import (
	"context"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"marko/internal/platform/db"
	"marko/internal/platform/httpx"
)

type Service struct {
	pool *pgxpool.Pool
	repo Repository
}

func NewService(pool *pgxpool.Pool) *Service { return &Service{pool: pool} }

var errLastAdmin = httpx.Conflict("LAST_ADMIN", "Project phải còn ít nhất một admin.")

func (s *Service) require(ctx context.Context, q db.DBTX, projectID, userID uuid.UUID, admin bool) (Role, error) {
	role, ok, err := s.repo.Role(ctx, q, projectID, userID)
	if err != nil {
		return "", err
	}
	if !ok {
		return "", httpx.NotFound() // người ngoài (hoặc project không tồn tại): 404
	}
	if admin && role != Admin {
		return "", httpx.Forbidden()
	}
	return role, nil
}

// RequireMember là điểm kiểm tra quyền duy nhất: 404 cho người ngoài.
func (s *Service) RequireMember(ctx context.Context, projectID, userID uuid.UUID) (Role, error) {
	return s.require(ctx, s.pool, projectID, userID, false)
}

// RequireAdmin: 404 cho người ngoài, 403 cho member thiếu quyền.
func (s *Service) RequireAdmin(ctx context.Context, projectID, userID uuid.UUID) error {
	_, err := s.require(ctx, s.pool, projectID, userID, true)
	return err
}

// IsMember không trả lỗi cho người ngoài. Trong transaction phải truyền tx, để không chiếm thêm kết nối.
func (s *Service) IsMember(ctx context.Context, q db.DBTX, projectID, userID uuid.UUID) (bool, error) {
	_, ok, err := s.repo.Role(ctx, q, projectID, userID)
	return ok, err
}

// FilterMembers giữ lại những id còn là thành viên của project.
func (s *Service) FilterMembers(ctx context.Context, q db.DBTX, projectID uuid.UUID, ids []uuid.UUID) ([]uuid.UUID, error) {
	return s.repo.Filter(ctx, q, projectID, ids)
}

// Add thêm thành viên trong transaction của người gọi; đã là thành viên thì giữ vai trò cũ.
func (s *Service) Add(ctx context.Context, q db.DBTX, projectID, userID uuid.UUID, role Role) error {
	return s.repo.Add(ctx, q, projectID, userID, role)
}

func (s *Service) List(ctx context.Context, actor, projectID uuid.UUID) ([]MemberInfo, error) {
	if _, err := s.RequireMember(ctx, projectID, actor); err != nil {
		return nil, err
	}
	return s.repo.List(ctx, s.pool, projectID)
}

// ChangeRole: khoá dòng project rồi mới đếm admin.
func (s *Service) ChangeRole(ctx context.Context, actor, projectID, target uuid.UUID, role Role) (MemberInfo, error) {
	var out MemberInfo
	if !role.Valid() {
		return out, httpx.Invalid("Vai trò không hợp lệ.")
	}
	err := db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		if _, err := s.require(ctx, tx, projectID, actor, false); err != nil { // 404 trước khi khoá
			return err
		}
		if err := s.lock(ctx, tx, projectID); err != nil {
			return err
		}
		if _, err := s.require(ctx, tx, projectID, actor, true); err != nil {
			return err
		}
		cur, ok, err := s.repo.Role(ctx, tx, projectID, target)
		if err != nil {
			return err
		}
		if !ok {
			return httpx.NotFound()
		}
		if cur == Admin && role == Member {
			n, err := s.repo.CountAdmins(ctx, tx, projectID)
			if err != nil {
				return err
			}
			if n <= 1 {
				return errLastAdmin
			}
		}
		if err := s.repo.SetRole(ctx, tx, projectID, target, role); err != nil {
			return err
		}
		out, err = s.repo.Get(ctx, tx, projectID, target)
		return err
	})
	return out, err
}

// Remove xoá thành viên (admin) hoặc để chính mình rời project.
func (s *Service) Remove(ctx context.Context, actor, projectID, target uuid.UUID) error {
	return db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		if _, err := s.require(ctx, tx, projectID, actor, false); err != nil {
			return err
		}
		if err := s.lock(ctx, tx, projectID); err != nil {
			return err
		}
		if _, err := s.require(ctx, tx, projectID, actor, actor != target); err != nil {
			return err
		}
		cur, ok, err := s.repo.Role(ctx, tx, projectID, target)
		if err != nil {
			return err
		}
		if !ok {
			return httpx.NotFound()
		}
		if cur == Admin {
			n, err := s.repo.CountAdmins(ctx, tx, projectID)
			if err != nil {
				return err
			}
			if n <= 1 {
				return errLastAdmin
			}
		}
		return s.repo.Delete(ctx, tx, projectID, target)
	})
}

func (s *Service) SetEmailEnabled(ctx context.Context, actor, projectID uuid.UUID, on bool) error {
	if _, err := s.RequireMember(ctx, projectID, actor); err != nil {
		return err
	}
	return s.repo.SetEmailEnabled(ctx, s.pool, projectID, actor, on)
}

func (s *Service) lock(ctx context.Context, q db.DBTX, projectID uuid.UUID) error {
	ok, err := s.repo.LockProject(ctx, q, projectID)
	if err != nil {
		return err
	}
	if !ok {
		return httpx.NotFound()
	}
	return nil
}

// LockProjectsOf khoá mọi project của user trong transaction của người gọi, theo thứ tự id.
func (s *Service) LockProjectsOf(ctx context.Context, tx db.DBTX, userID uuid.UUID) error {
	return s.repo.LockProjectsOf(ctx, tx, userID)
}

// SoleAdmin: project mà user là admin duy nhất, tách theo còn thành viên khác (blocking) hay chỉ có mình (deleting).
// Trong transaction xoá tài khoản phải gọi sau LockProjectsOf để đọc dữ liệu mới.
func (s *Service) SoleAdmin(ctx context.Context, q db.DBTX, userID uuid.UUID) (blocking, deleting []ProjectRef, err error) {
	return s.repo.SoleAdmin(ctx, q, userID)
}
