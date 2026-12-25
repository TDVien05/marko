package document

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"marko/internal/features/document/render"
	"marko/internal/features/document/viewer"
	"marko/internal/platform/httpx"
	"marko/internal/platform/ratelimit"
)

// Năm khách cùng lúc: một khách vào, bốn khách bị 503 BUSY. Thành viên vẫn vào được lượt đọc còn lại.
func TestGuestsLeaveAReadSlotForMembers(t *testing.T) {
	g := newGate()
	var inside []func()
	for i := 0; i < 5; i++ {
		ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
		leave, err := g.enter(ctx, uuid.New(), g.guests, g.reads)
		cancel()
		if err == nil {
			inside = append(inside, leave)
			continue
		}
		var he *httpx.Error
		if !errors.As(err, &he) || he.Status != 503 || he.Code != "BUSY" {
			t.Fatalf("khách %d: lỗi %v, muốn 503 BUSY", i, err)
		}
	}
	if len(inside) != 1 {
		t.Fatalf("%d khách vào cùng lúc, muốn 1", len(inside))
	}

	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	member1, err := g.enter(ctx, uuid.New(), g.reads)
	if err != nil {
		t.Fatalf("thành viên không vào được lượt đọc còn lại: %v", err)
	}
	// Hai lượt đọc đều có người (một khách, một thành viên): thành viên thứ hai phải chờ rồi hết hạn.
	ctx2, cancel2 := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel2()
	if _, err := g.enter(ctx2, uuid.New(), g.reads); err == nil {
		t.Fatal("thành viên thứ hai vào khi hai lượt đọc đã đầy")
	}
	member1()
	ctx3, cancel3 := context.WithTimeout(context.Background(), time.Second)
	defer cancel3()
	member2, err := g.enter(ctx3, uuid.New(), g.reads)
	if err != nil {
		t.Fatalf("sau khi có lượt trống, thành viên không vào được: %v", err)
	}
	member2()
	inside[0]()
}

// Khách hết ngân sách chung (render-guests) bị 429 trước khi vào hàng đợi; thành viên vẫn render được.
func TestGuestBudgetDoesNotBlockMembers(t *testing.T) {
	r, err := render.New(viewer.Script, render.ThemeCSS, "http://localhost:5173")
	if err != nil {
		t.Fatal(err)
	}
	s := &Service{renderer: r, limiter: ratelimit.New(), gate: newGate()}
	s.limiter.Allow(guestKey, guestRenderPerHour, guestRenderPerHour, time.Hour)

	ctx := context.Background()
	_, err = s.renderPage(ctx, uuid.New(), "markdown", "# Khách\n", true, nil, true)
	var he *httpx.Error
	if !errors.As(err, &he) || he.Status != 429 || he.Code != "RATE_LIMITED" {
		t.Fatalf("khách khi hết ngân sách: lỗi %v, muốn 429 RATE_LIMITED", err)
	}

	page, err := s.renderPage(ctx, uuid.New(), "markdown", "# Thành viên\n", true, nil, false)
	if err != nil || !strings.Contains(page.HTML, "Thành viên") {
		t.Fatalf("thành viên khi khách hết ngân sách: lỗi %v, HTML không có nội dung", err)
	}
}
