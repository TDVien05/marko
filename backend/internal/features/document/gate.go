package document

import (
	"context"
	"sync"
	"time"

	"github.com/google/uuid"

	"marko/internal/platform/httpx"
)

const renderWait = 20 * time.Second // chờ tới lượt tối đa

// gate xếp hàng render, ai tới trước chạy trước: mỗi người dùng một lượt, cả server một lượt cho file mới upload
// và hai lượt cho tài liệu đã nhận. File mới chưa qua kiểm tra nên không được chiếm chỗ của người đang đọc.
// Khách (guests) chỉ có một lượt và còn phải chiếm một trong hai lượt đọc, nên luôn còn lượt cho người đăng nhập.
type gate struct {
	uploads, reads, guests chan struct{}
	mu                     sync.Mutex
	users                  map[uuid.UUID]*turn
}

type turn struct {
	ch chan struct{}
	n  int // số yêu cầu đang giữ hoặc chờ; về 0 thì xoá khỏi map
}

func newGate() *gate {
	return &gate{uploads: make(chan struct{}, 1), reads: make(chan struct{}, 2), guests: make(chan struct{}, 1), users: map[uuid.UUID]*turn{}}
}

// enter chiếm lượt của user rồi lần lượt từng slot; hỏng giữa chừng thì trả ngược lại những gì đã chiếm.
// Không deadlock vì slot luôn được lấy theo cùng thứ tự: guests trước reads.
func (g *gate) enter(ctx context.Context, user uuid.UUID, slots ...chan struct{}) (leave func(), err error) {
	ctx, cancel := context.WithTimeout(ctx, renderWait)
	defer cancel()
	g.mu.Lock()
	t := g.users[user]
	if t == nil {
		t = &turn{ch: make(chan struct{}, 1)}
		g.users[user] = t
	}
	t.n++
	g.mu.Unlock()
	drop := func() {
		g.mu.Lock()
		if t.n--; t.n == 0 {
			delete(g.users, user)
		}
		g.mu.Unlock()
	}
	select {
	case t.ch <- struct{}{}:
	case <-ctx.Done():
		drop()
		return nil, httpx.RateLimited()
	}
	var held []chan struct{}
	release := func() {
		for i := len(held) - 1; i >= 0; i-- {
			<-held[i]
		}
		<-t.ch
		drop()
	}
	for _, slot := range slots {
		select {
		case slot <- struct{}{}:
			held = append(held, slot)
		case <-ctx.Done():
			release()
			return nil, httpx.New(503, "BUSY", "Máy chủ đang bận. Vui lòng thử lại sau ít phút.")
		}
	}
	return release, nil
}
