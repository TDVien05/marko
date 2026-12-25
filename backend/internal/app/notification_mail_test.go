package app_test

import (
	"fmt"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"

	"marko/internal/platform/config"
)

// Email gộp của thông báo (NOTI-2): gộp, bỏ dòng đã đọc, người đã rời, comment đã xoá; retry; nền; dọn dẹp.

// cfgWithDelay là cấu hình app có NotifyDelay, để vòng nền chạy.
func cfgWithDelay(d time.Duration) config.Config {
	return config.Config{AppOrigin: appOrigin, MailFrom: "Marko <no-reply@marko.local>", NotifyDelay: d}
}

// Tám comment nhắc cùng một người thành một email có đủ tám link.
func TestEightCommentsBecomeOneEmail(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Gộp tám")
	var tids []uuid.UUID
	for i := 0; i < 8; i++ {
		tid, _ := w.thread(w.b, fmt.Sprintf("Comment số %d nhắc C", i), w.c)
		tids = append(tids, tid)
	}
	got := w.counts(w.c)
	expectCounts(t, "tám comment", got, 1)
	msg := e.mail.to(w.c.email)[0]
	if !strings.Contains(msg.Subject, "8 thông báo mới") {
		t.Errorf("tiêu đề email gộp: %q", msg.Subject)
	}
	for _, tid := range tids {
		link := "?thread=" + tid.String()
		if n := strings.Count(msg.Text, link); n != 1 {
			t.Errorf("link %s xuất hiện %d lần trong bản text, muốn 1", link, n)
		}
	}
	if n := strings.Count(msg.Text, "?thread="); n != 8 {
		t.Errorf("số link trong email: %d, muốn 8", n)
	}
}

// Người đã đọc thông báo trước khi email được gửi thì không nhận email.
func TestReadBeforeSendMeansNoEmail(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Đọc trước")
	w.thread(w.b, "Nhắc C", w.c)
	id := e.notifs(w.c).Items[0].ID
	e.must(e.do(http.MethodPost, "/api/notifications/read", w.c, map[string]any{"ids": []uuid.UUID{id}}), http.StatusNoContent)
	expectCounts(t, "đã đọc trước khi gửi", w.counts(w.c), 0)
}

// Người đã rời project, hoặc comment đã xoá, thì không có email.
func TestLeaverAndDeletedCommentGetNoEmail(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Rời và xoá")
	w.thread(w.b, "Nhắc C", w.c)
	_, cid := w.thread(w.b, "Nhắc D", w.d)
	w.removeMember(w.a, w.c)
	w.deleteComment(w.b, cid)
	expectCounts(t, "rời project và comment xoá", w.counts(w.c, w.d), 0, 0)
}

// Email lỗi lần đầu: app đóng, email chưa đi; app sau gửi đúng một email (không gửi trùng, không mất).
func TestFailedSendIsRetriedByNextApp(t *testing.T) {
	m1 := &fakeMailer{}
	e := newEnvWithMailer(t, m1)
	w := e.newWorld("Gửi lại")
	m1.setFail(func(to string) bool { return to == w.c.email })
	w.thread(w.b, "Nhắc C", w.c)
	e.closeApp()
	if n := len(m1.to(w.c.email)); n != 0 {
		t.Fatalf("app lỗi vẫn gửi được %d email", n)
	}

	m2 := &fakeMailer{}
	newEnvWithMailer(t, m2).closeApp()
	if n := len(m2.to(w.c.email)); n != 1 {
		t.Errorf("app sau gửi %d email, muốn 1", n)
	}
}

// Lỗi đủ năm lần thì bỏ: đánh dấu xong, tries = 5, các lần sau không gửi nữa.
func TestFiveFailedSendsGiveUp(t *testing.T) {
	m := &fakeMailer{}
	e := newEnvWithMailer(t, m)
	w := e.newWorld("Năm lần")
	var attempts atomic.Int32
	m.setFail(func(to string) bool {
		if to == w.c.email {
			attempts.Add(1)
			return true
		}
		return false
	})
	w.thread(w.b, "Nhắc C", w.c)
	for i := 0; i < 5; i++ {
		// Mỗi app là một lần thử: Flush thử đúng một lần mỗi nhóm.
		newEnvWithMailer(t, m).closeApp()
	}
	if n := query[int](e, `select email_tries from notifications where user_id=$1`, w.c.id); n != 5 {
		t.Fatalf("sau năm lần lỗi: tries=%d, muốn 5", n)
	}
	if n := query[int](e, `select count(*) from notifications where user_id=$1 and email_done_at is null`, w.c.id); n != 0 {
		t.Fatalf("sau năm lần lỗi còn %d dòng chờ", n)
	}
	m.setFail(nil)
	newEnvWithMailer(t, m).closeApp()
	if n := len(m.to(w.c.email)); n != 0 {
		t.Errorf("sau năm lần lỗi vẫn gửi được %d email", n)
	}
}

// Vòng nền thử lại theo lịch lùi và dừng ở lần thứ năm; lùi email_after bằng SQL không kích hoạt thêm lần nào.
func TestBackgroundRetriesStopAtFive(t *testing.T) {
	m := &fakeMailer{}
	e := newEnvWithConfig(t, m, cfgWithDelay(100*time.Millisecond))
	w := e.newWorld("Nền năm lần")
	var attempts atomic.Int32
	m.setFail(func(to string) bool {
		if to == w.c.email {
			attempts.Add(1)
			return true
		}
		return false
	})
	w.thread(w.b, "Nhắc C", w.c)
	deadline := time.Now().Add(10 * time.Second)
	for attempts.Load() < 5 {
		if time.Now().After(deadline) {
			t.Fatalf("mới thử %d lần, muốn 5", attempts.Load())
		}
		time.Sleep(20 * time.Millisecond)
	}
	time.Sleep(1500 * time.Millisecond) // lâu hơn mọi khoảng lùi còn lại
	if n := attempts.Load(); n != 5 {
		t.Fatalf("sau lần thứ năm vẫn thử: %d lần", n)
	}
	if n := query[int](e, `select email_tries from notifications where user_id=$1`, w.c.id); n != 5 {
		t.Errorf("tries=%d, muốn 5", n)
	}
	e.exec(`update notifications set email_after = now() - interval '1 hour' where user_id=$1`, w.c.id)
	time.Sleep(500 * time.Millisecond)
	if n := attempts.Load(); n != 5 {
		t.Errorf("lùi email_after vẫn kích hoạt thử: %d lần", n)
	}
}

// Hai app cùng đóng một lúc: chỉ một email, vì mỗi nhóm được nhận đúng một lần.
func TestTwoAppsClosingAtOnceSendOneEmail(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Hai app")
	w.thread(w.b, "Nhắc C", w.c)
	m1, m2 := &fakeMailer{}, &fakeMailer{}
	e1, e2 := newEnvWithMailer(t, m1), newEnvWithMailer(t, m2)
	var wg sync.WaitGroup
	for _, x := range []*env{e1, e2} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			x.closeApp()
		}()
	}
	wg.Wait()
	if n := len(m1.to(w.c.email)) + len(m2.to(w.c.email)); n != 1 {
		t.Errorf("hai app đóng cùng lúc gửi %d email, muốn 1", n)
	}
}

// NotifyDelay nhỏ: vòng nền tự gửi, không cần đóng app.
func TestBackgroundSendsWithoutClose(t *testing.T) {
	m := &fakeMailer{}
	e := newEnvWithConfig(t, m, cfgWithDelay(100*time.Millisecond))
	w := e.newWorld("Nền")
	w.thread(w.b, "Nhắc C", w.c)
	e.waitMail(w.c.email, 0)
}

// Cleanup: xoá thông báo quá 90 ngày, giữ thông báo 89 ngày. Vòng nền chạy dọn khi khởi động.
func TestCleanupRemovesOnlyOlderThan90Days(t *testing.T) {
	e := newEnv(t) // chưa có vòng nền: chỉ để tạo dữ liệu
	w := e.newWorld("Dọn dẹp")
	old, _ := w.thread(w.b, "Cũ chín mươi mốt ngày", w.c)
	recent, _ := w.thread(w.b, "Gần chín mươi ngày", w.c)
	oldCID := query[uuid.UUID](e, `select comment_id from notifications where user_id=$1 and comment_id in (select id from comments where thread_id=$2)`, w.c.id, old)
	recentCID := query[uuid.UUID](e, `select comment_id from notifications where user_id=$1 and comment_id in (select id from comments where thread_id=$2)`, w.c.id, recent)
	e.exec(`update notifications set created_at = now() - interval '91 days' where comment_id=$1 and user_id=$2`, oldCID, w.c.id)
	e.exec(`update notifications set created_at = now() - interval '89 days' where comment_id=$1 and user_id=$2`, recentCID, w.c.id)

	// App có vòng nền: khởi động xong thì chạy dọn ngay. Delay lớn để không gửi email trong lúc test.
	e2 := newEnvWithConfig(t, &fakeMailer{}, cfgWithDelay(time.Hour))
	deadline := time.Now().Add(5 * time.Second)
	for query[int](e2, `select count(*) from notifications where comment_id=$1 and user_id=$2`, oldCID, w.c.id) != 0 {
		if time.Now().After(deadline) {
			t.Fatal("thông báo 91 ngày vẫn còn sau khi dọn")
		}
		time.Sleep(20 * time.Millisecond)
	}
	if n := query[int](e2, `select count(*) from notifications where comment_id=$1 and user_id=$2`, recentCID, w.c.id); n != 1 {
		t.Errorf("thông báo 89 ngày bị xoá: %d dòng", n)
	}
}

// Nhóm đến hạn theo mốc cũ nhất khi mốc mới nhất vẫn chưa tới: đã chờ đủ 5*delay thì gửi cả nhóm.
func TestOldestRowAfterFiveDelaysSendsGroup(t *testing.T) {
	m := &fakeMailer{}
	e := newEnvWithConfig(t, m, cfgWithDelay(2*time.Second))
	w := e.newWorld("Năm lần chờ")
	t1, _ := w.thread(w.b, "Nhắc C lần một", w.c)
	t2, _ := w.thread(w.b, "Nhắc C lần hai", w.c)
	// Dòng cũ đã chờ quá 5*delay (10 giây), dòng mới còn xa: chỉ quy tắc min(email_after) mới đưa nhóm đi.
	e.exec(`update notifications set email_after = now() - interval '11 seconds' where comment_id = (select c.id from comments c join threads th on th.id=c.thread_id where th.id=$1) and user_id=$2`, t1, w.c.id)
	e.exec(`update notifications set email_after = now() + interval '1 hour' where comment_id = (select c.id from comments c join threads th on th.id=c.thread_id where th.id=$1) and user_id=$2`, t2, w.c.id)

	msg := e.waitMail(w.c.email, 0)
	for _, tid := range []uuid.UUID{t1, t2} {
		if !strings.Contains(msg.Text, "?thread="+tid.String()) {
			t.Errorf("email thiếu thread %s: nhóm không được gửi đủ", tid)
		}
	}
}

// Đối chứng: dòng cũ nhất mới chờ 5 giây (chưa đủ 5*delay) và dòng còn lại ở tương lai: chưa đến hạn, không có email.
func TestNoSendBeforeFiveDelays(t *testing.T) {
	m := &fakeMailer{}
	e := newEnvWithConfig(t, m, cfgWithDelay(2*time.Second))
	w := e.newWorld("Chưa đủ năm lần chờ")
	t1, _ := w.thread(w.b, "Nhắc C lần một", w.c)
	t2, _ := w.thread(w.b, "Nhắc C lần hai", w.c)
	e.exec(`update notifications set email_after = now() - interval '5 seconds' where comment_id = (select c.id from comments c join threads th on th.id=c.thread_id where th.id=$1) and user_id=$2`, t1, w.c.id)
	e.exec(`update notifications set email_after = now() + interval '1 hour' where comment_id = (select c.id from comments c join threads th on th.id=c.thread_id where th.id=$1) and user_id=$2`, t2, w.c.id)

	time.Sleep(3 * time.Second) // vòng nền chạy mỗi giây; mốc cũ nhất chỉ đến hạn sau khoảng 5 giây nữa
	if n := len(m.to(w.c.email)); n != 0 {
		t.Errorf("nhóm gửi sớm hơn 5*delay: %d email", n)
	}
}
