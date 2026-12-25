// Package document: upload, version, hiển thị và tải tài liệu.
package document

import (
	"time"

	"github.com/google/uuid"

	"marko/internal/features/document/render"
	"marko/internal/features/member"
)

type Doc struct {
	ID              uuid.UUID      `json:"id"`
	ProjectID       uuid.UUID      `json:"projectId"`
	Title           string         `json:"title"`
	Format          string         `json:"format"`
	OpenThreadCount int            `json:"openThreadCount"`
	LatestVersion   int            `json:"latestVersion"`
	UpdatedBy       *member.Person `json:"updatedBy"`
	UpdatedAt       time.Time      `json:"updatedAt"`
}

type Version struct {
	ID         uuid.UUID      `json:"id"`
	Number     int            `json:"number"`
	Filename   string         `json:"filename"`
	UploadedBy *member.Person `json:"uploadedBy"`
	CreatedAt  time.Time      `json:"createdAt"`
}

type DocDetail struct {
	Doc
	Versions []Version          `json:"versions"`
	Role     Role               `json:"role"`
	CanShare bool               `json:"canShare"`
	LinkRole string             `json:"linkRole"`
	Project  *member.ProjectRef `json:"project"` // nil khi người gọi không phải thành viên project
}

// Role là vai trò thực của một người trên một tài liệu (lớn nhất của project, lời mời và link). Số khớp hàm SQL document_role.
type Role int

const (
	None Role = iota
	Viewer
	Commenter
	Editor
	Owner
)

var roleNames = [...]string{"none", "viewer", "commenter", "editor", "owner"}

func (r Role) String() string { return roleNames[r] }

func (r Role) MarshalJSON() ([]byte, error) { return []byte(`"` + r.String() + `"`), nil }

// Access là kết quả kiểm tra quyền trên một tài liệu.
type Access struct {
	ProjectID   uuid.UUID
	ProjectName string
	Role        Role
	Member      bool // là thành viên project
	CanShare    bool
	LinkRole    string
}

type Share struct {
	Email      string         `json:"email"`
	Role       string         `json:"role"`
	Person     *member.Person `json:"person"`
	SendFailed bool           `json:"sendFailed"`
	CreatedAt  time.Time      `json:"createdAt"`
}

type SharingMember struct {
	member.Person
	Role string `json:"role"` // owner (admin project) hoặc commenter (member); không có email
}

type Sharing struct {
	LinkRole string          `json:"linkRole"`
	Members  []SharingMember `json:"members"`
	Shares   []Share         `json:"shares"`
}

type ShareResult struct {
	Email  string `json:"email"`
	Status string `json:"status"` // sent, invalid, already_member, send_failed
}

type SharedDoc struct {
	ID        uuid.UUID      `json:"id"`
	ProjectID uuid.UUID      `json:"projectId"`
	Title     string         `json:"title"`
	Format    string         `json:"format"`
	Role      Role           `json:"role"`
	SharedBy  *member.Person `json:"sharedBy"`
	SharedAt  time.Time      `json:"sharedAt"`
	UpdatedAt time.Time      `json:"updatedAt"`
}

type UploadResult struct {
	Document Doc              `json:"document"`
	Warnings []render.Warning `json:"warnings"`
}

type VersionResult struct {
	Version  Version          `json:"version"`
	Warnings []render.Warning `json:"warnings"`
}

type PreviewResult struct {
	ID       uuid.UUID        `json:"id"`
	Warnings []render.Warning `json:"warnings"`
	Regions  []string         `json:"regions,omitempty"` // bản sửa tại chỗ: các khối sửa được
}

type WarningsResult struct {
	Warnings []render.Warning `json:"warnings"`
}

// imageMeta là ảnh hiệu lực của một version, chưa đọc data.
type imageMeta struct {
	ID      uuid.UUID
	Version int // version chứa ảnh
	Size    int
}

// versionRef là thông tin tối thiểu để kiểm tra quyền trên một version.
type versionRef struct {
	ID        uuid.UUID
	DocID     uuid.UUID
	ProjectID uuid.UUID
	Format    string
	Filename  string
	Number    int
	Latest    bool // là version mới nhất của tài liệu
}
