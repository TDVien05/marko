package app_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
)

// Dòng đang được một bản giữ thì bản khác không gửi; hết hạn giữ thì gửi đúng một lần.
func TestClaimedRowIsSentOnlyAfterLeaseEnds(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Giữ việc")
	w.thread(w.b, "Nhắc C", w.c)
	e.exec(`update notifications set email_claimed_until=now()+interval '1 minute', email_tries=1 where user_id=$1`, w.c.id)

	m2 := &fakeMailer{}
	newEnvWithMailer(t, m2).closeApp()
	if n := len(m2.to(w.c.email)); n != 0 {
		t.Fatalf("gửi %d email khi bản khác đang giữ, muốn 0", n)
	}

	e.exec(`update notifications set email_claimed_until=now()-interval '1 second' where user_id=$1`, w.c.id)
	newEnvWithMailer(t, m2).closeApp()
	newEnvWithMailer(t, m2).closeApp()
	if n := len(m2.to(w.c.email)); n != 1 {
		t.Errorf("sau khi hết hạn giữ gửi %d email, muốn 1", n)
	}
}

// Server bị tắt ngay sau khi có comment (NotifyDelay > 0) thì không xả hàng chờ; server sau gửi đúng một email.
func TestEarlyClosedAppLeavesMailForNextApp(t *testing.T) {
	m := &fakeMailer{}
	e1 := newEnvWithConfig(t, m, cfgWithDelay(2*time.Second))
	w := e1.newWorld("Đóng sớm")
	w.thread(w.b, "Nhắc C", w.c)
	e1.closeApp()
	if n := len(m.to(w.c.email)); n != 0 {
		t.Fatalf("app đóng ngay đã gửi %d email, muốn 0", n)
	}

	e2 := newEnvWithConfig(t, m, cfgWithDelay(2*time.Second))
	e2.waitMail(w.c.email, 0)
	e2.closeApp()
	if n := len(m.to(w.c.email)); n != 1 {
		t.Errorf("app thứ hai gửi %d email, muốn 1", n)
	}
}

// Được nhắc lại khi dòng cũ đang bị giữ: bản giữ không chặn email mới.
func TestMentionAgainDuringLeaseSendsNewEmail(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Nhắc lại")
	tid, cid := uuid.New(), uuid.New()
	body := newThreadBody(tid, cid, w.vid, "Nhắc C", ids(w.c))
	e.must(e.do(http.MethodPost, "/api/documents/"+w.did.String()+"/threads", w.b, body), http.StatusCreated)
	e.exec(`update notifications set email_claimed_until=now()+interval '1 minute' where user_id=$1`, w.c.id)
	// Sửa bỏ rồi nhắc lại C: mục mới được ghi lại thì RecordComment đặt lại dòng, bỏ lượt giữ.
	comment := "/api/comments/" + cid.String()
	e.must(e.do(http.MethodPatch, comment, w.b, map[string]any{"body": "Nhắc C", "mentionIds": []uuid.UUID{}}), http.StatusOK)
	e.must(e.do(http.MethodPatch, comment, w.b, map[string]any{"body": "Nhắc C", "mentionIds": ids(w.c)}), http.StatusOK)

	e.closeApp() // NotifyDelay = 0: đóng app thì xả hàng chờ
	if n := len(e.mail.to(w.c.email)); n != 1 {
		t.Errorf("sau khi được nhắc lại có %d email, muốn 1", n)
	}
}
