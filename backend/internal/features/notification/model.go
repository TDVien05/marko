// Package notification: hộp thông báo trong app và email gộp theo (người nhận, tài liệu) (NOTI-1..6).
package notification

import (
	"time"

	"github.com/google/uuid"

	"marko/internal/features/member"
)

// Kind của thông báo; khớp ràng buộc check của bảng notifications.
type Kind string

const (
	Mention Kind = "mention"
	Reply   Kind = "reply"
	Thread  Kind = "thread"
	Version Kind = "version"
)

type Item struct {
	ID            uuid.UUID      `json:"id"`
	Kind          Kind           `json:"kind"`
	ProjectID     uuid.UUID      `json:"projectId"`
	ProjectName   string         `json:"projectName"`
	DocumentID    uuid.UUID      `json:"documentId"`
	DocumentTitle string         `json:"documentTitle"`
	ThreadID      *uuid.UUID     `json:"threadId"`
	VersionNumber *int           `json:"versionNumber"`
	Actor         *member.Person `json:"actor"`
	Excerpt       string         `json:"excerpt"`
	CreatedAt     time.Time      `json:"createdAt"`
	Read          bool           `json:"read"`
}

type List struct {
	Unread int    `json:"unread"`
	Items  []Item `json:"items"`
}
