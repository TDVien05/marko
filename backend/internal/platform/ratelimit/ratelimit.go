// Package ratelimit là bộ giới hạn tần suất cửa sổ cố định, lưu trong bộ nhớ.
package ratelimit

import (
	"context"
	"sync"
	"time"
)

// shortcut: trạng thái nằm trong bộ nhớ của một process, nên chỉ đúng khi chạy một instance
// và bị xoá khi restart; chạy nhiều instance thì chuyển sang Redis hoặc bảng Postgres.

type entry struct {
	count int
	reset time.Time
}

type Limiter struct {
	mu  sync.Mutex
	m   map[string]*entry
	now func() time.Time
}

func New() *Limiter { return &Limiter{m: map[string]*entry{}, now: time.Now} }

// Allow cộng n vào bộ đếm của key; false nếu vượt limit trong cửa sổ (khi đó không cộng).
func (l *Limiter) Allow(key string, n, limit int, window time.Duration) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	e := l.m[key]
	if e == nil || !now.Before(e.reset) {
		e = &entry{reset: now.Add(window)}
		l.m[key] = e
	}
	if e.count+n > limit {
		return false
	}
	e.count = max(e.count+n, 0) // n âm là trả lại; cửa sổ đã đổi thì không để đếm âm
	return true
}

func (l *Limiter) sweep() {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	for k, e := range l.m {
		if !now.Before(e.reset) {
			delete(l.m, k)
		}
	}
}

// Run dọn các key hết hạn định kỳ để map không lớn mãi; chạy đến khi ctx kết thúc.
func (l *Limiter) Run(ctx context.Context) {
	t := time.NewTicker(time.Minute)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			l.sweep()
		}
	}
}
