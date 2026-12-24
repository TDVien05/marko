// Package member quản lý thành viên project và là nơi duy nhất kiểm tra quyền.
package member

import (
	"time"

	"github.com/google/uuid"
)

type Role string

const (
	Admin  Role = "admin"
	Member Role = "member"
)

func (r Role) Valid() bool { return r == Admin || r == Member }

// Person là thông tin công khai của một người; nil khi tài khoản đã bị xoá.
type Person struct {
	ID        uuid.UUID `json:"id"`
	Name      string    `json:"name"`
	AvatarURL *string   `json:"avatarUrl"`
}

// NewPerson dựng *Person từ cột của LEFT JOIN users; nil nếu id rỗng.
func NewPerson(id *uuid.UUID, name, avatar *string) *Person {
	if id == nil {
		return nil
	}
	p := &Person{ID: *id, AvatarURL: avatar}
	if name != nil {
		p.Name = *name
	}
	return p
}

type MemberInfo struct {
	Person
	Email    string    `json:"email"`
	Role     Role      `json:"role"`
	JoinedAt time.Time `json:"joinedAt"`
}

// ProjectRef là project rút gọn, dùng trong cảnh báo xoá tài khoản.
type ProjectRef struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
}
