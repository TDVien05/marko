// Package bg chạy việc nền (gửi email thông báo) có theo dõi để shutdown chờ được.
package bg

import (
	"context"
	"log/slog"
	"sync"
	"time"
)

type Runner struct {
	mu     sync.Mutex
	wg     sync.WaitGroup
	closed bool
}

// Go chạy fn trong goroutine với context riêng có timeout; panic được bắt và ghi log.
func (r *Runner) Go(name string, timeout time.Duration, fn func(ctx context.Context)) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		slog.Warn("bg: đã đóng, bỏ qua việc nền", "job", name)
		return
	}
	r.wg.Add(1)
	r.mu.Unlock()
	go func() {
		defer r.wg.Done()
		defer func() {
			if p := recover(); p != nil {
				slog.Error("bg: panic", "job", name, "panic", p)
			}
		}()
		ctx, cancel := context.WithTimeout(context.Background(), timeout)
		defer cancel()
		fn(ctx)
	}()
}

// Close không nhận việc mới và chờ việc đang chạy, tối đa đến khi ctx hết hạn.
func (r *Runner) Close(ctx context.Context) error {
	r.mu.Lock()
	r.closed = true
	r.mu.Unlock()
	done := make(chan struct{})
	go func() { r.wg.Wait(); close(done) }()
	select {
	case <-done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
