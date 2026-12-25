// Package comment: thread, comment, resolve, mention. Idempotent theo ID do client tạo.
package comment

import (
	"time"

	"github.com/google/uuid"

	"marko/internal/features/member"
)

type Anchor struct {
	Exact  string `json:"exact"`
	Prefix string `json:"prefix"`
	Suffix string `json:"suffix"`
	Start  int    `json:"start"`
	End    int    `json:"end"`
}

type Comment struct {
	ID        uuid.UUID       `json:"id"`
	Author    *member.Person  `json:"author"`
	Body      string          `json:"body"`
	Mentions  []member.Person `json:"mentions"`
	CreatedAt time.Time       `json:"createdAt"`
	EditedAt  *time.Time      `json:"editedAt"`
	Deleted   bool            `json:"deleted"`
}

type Thread struct {
	ID            uuid.UUID      `json:"id"`
	VersionID     uuid.UUID      `json:"versionId"`
	VersionNumber int            `json:"versionNumber"`
	Anchor        *Anchor        `json:"anchor"`
	ResolvedAt    *time.Time     `json:"resolvedAt"`
	ResolvedBy    *member.Person `json:"resolvedBy"`
	Suggestion    *string        `json:"suggestion"` // nội dung thay cho anchor.exact, "" là xoá đoạn; nil: thread thường
	Decision      *string        `json:"decision"`   // "accepted", "rejected" hoặc nil
	CreatedAt     time.Time      `json:"createdAt"`
	Comments      []Comment      `json:"comments"`
}

type ThreadList struct {
	LatestVersion int      `json:"latestVersion"`
	Threads       []Thread `json:"threads"`
}

// commentRow là comment kèm thread chứa nó.
type commentRow struct {
	Comment
	ThreadID uuid.UUID
}
