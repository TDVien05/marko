package document

import (
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestPreviewsKeepOnePerUserAndStayUnderLimit(t *testing.T) {
	var s previews
	mk := func(user uuid.UUID, size int) *preview {
		return &preview{id: uuid.New(), user: user, html: strings.Repeat("x", size), at: time.Now()}
	}
	a, b, c := uuid.New(), uuid.New(), uuid.New()
	old, cur := mk(a, 10), mk(a, 20)
	s.put(old)
	s.put(cur)
	if s.get(old.id, a) != nil || s.get(cur.id, a) != cur || s.total != 20 {
		t.Fatalf("mỗi người chỉ giữ bản mới nhất; tổng %d", s.total)
	}
	if s.get(cur.id, b) != nil {
		t.Error("người khác đọc được bản xem trước")
	}
	big, next := mk(b, maxPreviewTotal-10), mk(c, 100)
	s.put(big) // đẩy bản của a ra
	if s.get(cur.id, a) != nil || s.get(big.id, b) != big {
		t.Error("quá tổng dung lượng thì phải bỏ bản cũ nhất")
	}
	s.put(next)
	if s.get(big.id, b) != nil || s.get(next.id, c) != next || s.total != 100 {
		t.Errorf("tổng %d, muốn 100", s.total)
	}
	next.at = time.Now().Add(-previewFor)
	if s.get(next.id, c) != nil {
		t.Error("bản hết hạn vẫn đọc được")
	}
}
