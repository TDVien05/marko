package document

import (
	"sync"
	"time"

	"github.com/google/uuid"
)

const (
	previewFor      = 10 * time.Minute
	maxPreviewTotal = 128 << 20
)

type preview struct {
	id, user, doc uuid.UUID
	html, csp     string
	at            time.Time
}

// previews giữ bản xem trước đã render: mỗi người một bản, hết hạn sau previewFor, tổng tối đa maxPreviewTotal.
// shortcut: nằm trong bộ nhớ một process, mất khi khởi động lại (client tạo lại); chạy nhiều instance thì chuyển sang Postgres.
type previews struct {
	mu    sync.Mutex
	items []*preview // cũ nhất trước
	total int
}

func (s *previews) drop(match func(*preview) bool) {
	kept := make([]*preview, 0, len(s.items))
	for _, p := range s.items {
		if match(p) {
			s.total -= len(p.html)
		} else {
			kept = append(kept, p)
		}
	}
	s.items = kept
}

func (s *previews) put(p *preview) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.drop(func(o *preview) bool { return o.user == p.user })
	for len(s.items) > 0 && s.total+len(p.html) > maxPreviewTotal {
		oldest := s.items[0]
		s.drop(func(o *preview) bool { return o == oldest })
	}
	s.items = append(s.items, p)
	s.total += len(p.html)
	time.AfterFunc(previewFor, func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		s.drop(func(o *preview) bool { return o == p })
	})
}

// get trả nil nếu không có, đã hết hạn hoặc là của người khác.
func (s *previews) get(id, user uuid.UUID) *preview {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, p := range s.items {
		if p.id == id && p.user == user && time.Since(p.at) < previewFor {
			return p
		}
	}
	return nil
}
