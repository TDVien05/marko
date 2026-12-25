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
	Versions []Version `json:"versions"`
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
}
