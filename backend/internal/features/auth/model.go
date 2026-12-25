// Package auth: đăng nhập bằng magic link hoặc Google, session lưu trong database.
package auth

import (
	"github.com/google/uuid"

	"marko/internal/features/member"
)

type User struct {
	ID        uuid.UUID `json:"id"`
	Email     string    `json:"email"`
	Name      string    `json:"name"`
	AvatarURL *string   `json:"avatarUrl"`
}

// AccountDeletion cho biết xoá tài khoản sẽ ảnh hưởng project nào: blocking chặn xoá (còn thành viên khác
// mà mình là admin duy nhất), deleting bị xoá theo (chỉ có mình).
type AccountDeletion struct {
	Blocking []member.ProjectRef `json:"blocking"`
	Deleting []member.ProjectRef `json:"deleting"`
}
