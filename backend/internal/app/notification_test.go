package app_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

// notifWorld là một project có admin A (người upload) và ba thành viên B, C, D. Không gửi email mời,
// nên mọi email trong test đều do thao tác của test tạo ra.
type notifWorld struct {
	e          *env
	a, b, c, d *user
	pid, did   uuid.UUID
	vid        uuid.UUID
}

func (e *env) newWorld(projectName string) *notifWorld {
	e.t.Helper()
	w := &notifWorld{e: e, a: e.newUser("Anh An"), b: e.newUser("Bình"), c: e.newUser("Chi"), d: e.newUser("Dũng")}
	w.pid = e.newProject(w.a, projectName)
	for _, u := range []*user{w.b, w.c, w.d} {
		e.addMember(w.pid, u, "member")
	}
	w.did, w.vid = e.uploadDoc(w.a, w.pid, "bao-cao.md", "# Báo cáo\n\nĐoạn văn cần xem.\n")
	return w
}

func ids(us ...*user) []uuid.UUID {
	out := make([]uuid.UUID, 0, len(us))
	for _, u := range us {
		out = append(out, u.id)
	}
	return out
}

// thread: u tạo thread trên đoạn "đoạn" của tài liệu, nhắc các người đã cho.
func (w *notifWorld) thread(u *user, body string, mentions ...*user) (uuid.UUID, uuid.UUID) {
	w.e.t.Helper()
	tid, cid := uuid.New(), uuid.New()
	w.e.must(w.e.do(http.MethodPost, "/api/documents/"+w.did.String()+"/threads", u,
		newThreadBody(tid, cid, w.vid, body, ids(mentions...))), http.StatusCreated)
	return tid, cid
}

func (w *notifWorld) reply(u *user, tid uuid.UUID, body string, mentions ...*user) {
	w.e.t.Helper()
	w.e.must(w.e.do(http.MethodPost, "/api/threads/"+tid.String()+"/comments", u,
		map[string]any{"id": uuid.New(), "body": body, "mentionIds": ids(mentions...)}), http.StatusCreated)
}

func (w *notifWorld) mute(u *user) {
	w.e.t.Helper()
	w.e.must(w.e.do(http.MethodPatch, "/api/projects/"+w.pid.String()+"/notifications", u, map[string]bool{"emailEnabled": false}), http.StatusNoContent)
}

// counts trả về số email mỗi người nhận sau khi chờ mọi việc nền xong.
func (w *notifWorld) counts(us ...*user) []int {
	w.e.closeApp()
	out := make([]int, len(us))
	for i, u := range us {
		out[i] = len(w.e.mail.to(u.email))
	}
	return out
}

// notifList là phần đọc của GET /api/notifications.
type notifList struct {
	Unread int `json:"unread"`
	Items  []struct {
		ID            uuid.UUID  `json:"id"`
		Kind          string     `json:"kind"`
		DocumentID    uuid.UUID  `json:"documentId"`
		ThreadID      *uuid.UUID `json:"threadId"`
		VersionNumber *int       `json:"versionNumber"`
		Actor         *person    `json:"actor"`
		Excerpt       string     `json:"excerpt"`
		CreatedAt     string     `json:"createdAt"`
		Read          bool       `json:"read"`
	} `json:"items"`
}

func (e *env) notifs(u *user) notifList {
	e.t.Helper()
	return decode[notifList](e.t, e.must(e.do(http.MethodGet, "/api/notifications", u, nil), http.StatusOK))
}

// inbox trả về số thông báo chưa đọc của mỗi người qua API (hộp thông báo trong app).
func (e *env) inbox(us ...*user) []int {
	e.t.Helper()
	out := make([]int, len(us))
	for i, u := range us {
		out[i] = e.notifs(u).Unread
	}
	return out
}

func expectCounts(t *testing.T, label string, got []int, want ...int) {
	t.Helper()
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("%s: người %d nhận %d email, muốn %d (cả %v, muốn %v)", label, i, got[i], want[i], got, want)
		}
	}
}

// Mention và thread mới: người được nhắc và người upload đều nhận đúng một email; người viết không nhận.
func TestNewThreadEmailsMentionedAndUploader(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Thông báo")
	tid, _ := w.thread(w.b, "Xem giúp đoạn này", w.c)
	got := w.counts(w.a, w.b, w.c, w.d)
	expectCounts(t, "thread mới", got, 1, 0, 1, 0)

	msg := e.mail.to(w.c.email)[0]
	link := appOrigin + "/p/" + w.pid.String() + "/d/" + w.did.String() + "?thread=" + tid.String()
	// "> đoạn" là dòng trích dẫn do mail.Content viết; chữ "đoạn" một mình xuất hiện trong nội dung nên không đủ.
	for _, need := range []string{"Bình", "Báo cáo", "> đoạn", "Xem giúp đoạn này", link} {
		if !strings.Contains(msg.Text, need) {
			t.Errorf("email thiếu %q:\n%s", need, msg.Text)
		}
	}
	if !strings.Contains(msg.Subject, "đã nhắc đến bạn") {
		t.Errorf("tiêu đề email người được nhắc: %q", msg.Subject)
	}
}

// Trả lời: người từng tham gia nhận email, người viết thì không.
func TestReplyNotifiesParticipantsExceptAuthor(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Trả lời")
	tid, _ := w.thread(w.b, "Mở đầu")
	w.reply(w.a, tid, "A trả lời")
	w.reply(w.c, tid, "C trả lời")
	got := w.counts(w.a, w.b, w.c, w.d)
	// Email gộp theo (người nhận, tài liệu): A có 2 thông báo (thread mới, reply của C) và B có 2 (reply của A và C)
	// nên mỗi người nhận 1 email. C và D: không.
	expectCounts(t, "trả lời", got, 1, 1, 0, 0)
	expectCounts(t, "trả lời (hộp)", w.e.inbox(w.a, w.b, w.c, w.d), 2, 2, 0, 0)
}

// Một người khớp nhiều điều kiện chỉ nhận một email cho một comment.
func TestAtMostOneEmailPerPersonPerComment(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Một email")
	tid, _ := w.thread(w.b, "Nhắc A và C", w.a, w.c)
	w.reply(w.a, tid, "A đáp")
	w.reply(w.c, tid, "C nhắc lại A và B", w.a, w.b)
	got := w.counts(w.a, w.b, w.c, w.d)
	// Thông báo (mỗi người tối đa một dòng cho một comment): A 2, B 2, C 1, D 0. Email gộp theo tài liệu nên A và B
	// mỗi người 1 email, C 1 email, D không có.
	expectCounts(t, "mỗi người một email", got, 1, 1, 1, 0)
	expectCounts(t, "mỗi người một email (hộp)", w.e.inbox(w.a, w.b, w.c, w.d), 2, 2, 1, 0)
}

func TestNobodyEmailsThemselves(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Tự nhắc")
	w.thread(w.b, "Nhắc chính mình và A", w.b, w.a)
	got := w.counts(w.a, w.b)
	expectCounts(t, "tự nhắc", got, 1, 0)
}

func TestMutedMembersGetNothing(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Tắt email")
	w.mute(w.a)
	w.mute(w.c)
	tid, _ := w.thread(w.b, "Nhắc C", w.c)
	w.reply(w.d, tid, "D nhắc C lần nữa", w.c)
	got := w.counts(w.a, w.b, w.c, w.d)
	// A và C đã tắt nên không nhận gì. B là người tham gia thread, nhận reply của D.
	expectCounts(t, "người tắt email", got, 0, 1, 0, 0)
	// Tắt email không tắt hộp thông báo: C vẫn có hai thông báo, A có thông báo thread mới vì là người upload.
	expectCounts(t, "người tắt email (hộp)", w.e.inbox(w.a, w.b, w.c, w.d), 1, 1, 2, 0)
}

func TestMutedMentionSkipsOnlyTheMutedPerson(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Một người tắt")
	w.mute(w.c)
	tid, _ := w.thread(w.b, "Mở đầu", w.c)
	w.reply(w.d, tid, "D đáp")
	got := w.counts(w.a, w.b, w.c, w.d)
	expectCounts(t, "một người tắt", got, 1, 1, 0, 0)
}

// Sửa comment chỉ báo người mới được nhắc.
func TestEditNotifiesOnlyNewMentions(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Sửa")
	_, cid := w.thread(w.b, "Chưa nhắc ai")
	edit := func(body string, mentions ...*user) {
		w.e.must(w.e.do(http.MethodPatch, "/api/comments/"+cid.String(), w.b,
			map[string]any{"body": body, "mentionIds": ids(mentions...)}), http.StatusOK)
	}
	edit("Giờ nhắc C", w.c)
	edit("Giờ nhắc C và D", w.c, w.d)
	edit("Giờ nhắc C và D, sửa chữ", w.c, w.d)
	got := w.counts(w.a, w.c, w.d)
	// A: thread mới 1. C: được nhắc lần sửa đầu 1. D: được nhắc lần sửa thứ hai 1.
	expectCounts(t, "sửa", got, 1, 1, 1)
}

// Tên người và tên project/tài liệu có thẻ HTML phải được escape trong email HTML.
func TestEmailHTMLEscapesUserInput(t *testing.T) {
	e := newEnv(t)
	evil := e.newUser("<b>x</b>")
	w := e.newWorld("<i>Dự án</i>")
	e.addMember(w.pid, evil, "member")
	w.thread(evil, "<img src=x onerror=alert(1)>", w.c)
	got := w.counts(w.c)
	expectCounts(t, "escape", got, 1)

	html := e.mail.to(w.c.email)[0].HTML
	for _, bad := range []string{"<b>x</b>", "<i>Dự án</i>", "<img src=x"} {
		if strings.Contains(html, bad) {
			t.Errorf("email HTML còn thẻ thô %q", bad)
		}
	}
	for _, good := range []string{"&lt;b&gt;x&lt;/b&gt;", "&lt;i&gt;Dự án&lt;/i&gt;"} {
		if !strings.Contains(html, good) {
			t.Errorf("email HTML thiếu %q", good)
		}
	}
}

// Tắt email của project không ảnh hưởng email mời.
func TestInvitationMailIgnoresMute(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Mời sau khi tắt")
	w.mute(w.b)
	other := e.newProject(w.a, "Dự án khác")
	e.must(e.do(http.MethodPost, "/api/projects/"+other.String()+"/invitations", w.a,
		map[string]any{"emails": []string{w.b.email}, "role": "member"}), http.StatusOK)
	if n := len(e.mail.to(w.b.email)); n != 1 {
		t.Errorf("email mời tới người đã tắt email: %d, muốn 1", n)
	}
}

// App.Close phải chờ email nền đang gửi, dù SMTP chậm.
func TestCloseWaitsForSlowMail(t *testing.T) {
	m := &fakeMailer{delay: 300 * time.Millisecond}
	e := newEnvWithMailer(t, m)
	w := e.newWorld("Chậm")
	w.thread(w.b, "Gửi chậm", w.c)
	e.closeApp()
	if n := len(m.to(w.c.email)); n != 1 {
		t.Errorf("sau App.Close còn %d email được gửi, muốn 1", n)
	}
}
