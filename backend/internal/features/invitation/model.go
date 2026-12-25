// Package invitation: mời thành viên bằng email, xem trước và nhận lời mời.
package invitation

import (
	"time"

	"github.com/google/uuid"

	"marko/internal/features/member"
)

type Invitation struct {
	ID         uuid.UUID      `json:"id"`
	Email      string         `json:"email"`
	Role       member.Role    `json:"role"`
	InvitedBy  *member.Person `json:"invitedBy"`
	ExpiresAt  time.Time      `json:"expiresAt"`
	Expired    bool           `json:"expired"`
	SendFailed bool           `json:"sendFailed"`
	Declined   bool           `json:"declined"`
	CreatedAt  time.Time      `json:"createdAt"`
}

// record là dòng database kèm thông tin cần để xử lý (không ra JSON).
type record struct {
	Invitation
	ProjectID   uuid.UUID
	ProjectName string
	InviterName *string
	AcceptedAt  *time.Time
}

// closed: đã nhận, đã từ chối hoặc hết hạn nên không trả lời được nữa.
func (r *record) closed() bool { return r.AcceptedAt != nil || r.Declined || r.Expired }

type Result struct {
	Email  string `json:"email"`
	Status string `json:"status"` // sent, invalid, already_member, send_failed
}

// MyInvitation là lời mời đang chờ gửi tới email của người đang đăng nhập.
type MyInvitation struct {
	ID          uuid.UUID   `json:"id"`
	ProjectName string      `json:"projectName"`
	InviterName *string     `json:"inviterName"`
	Role        member.Role `json:"role"`
	ExpiresAt   time.Time   `json:"expiresAt"`
}
