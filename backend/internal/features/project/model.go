// Package project: tạo, sửa, xoá project và liệt kê project của người dùng.
package project

import (
	"time"

	"github.com/google/uuid"

	"marko/internal/features/member"
)

type Project struct {
	ID            uuid.UUID   `json:"id"`
	Name          string      `json:"name"`
	Description   string      `json:"description"`
	Role          member.Role `json:"role"`
	EmailEnabled  bool        `json:"emailEnabled"`
	MemberCount   int         `json:"memberCount"`
	DocumentCount int         `json:"documentCount"`
	UpdatedAt     time.Time   `json:"updatedAt"`
}
