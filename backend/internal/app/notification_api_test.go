package app_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
)

// Hộp thông báo (NOTI-1, NOTI-3..5): đọc qua API, đánh dấu đã đọc, sửa comment, upload version.

// comment gửi một comment trả lời với ID chọn trước, để test còn biết ID đó.
func (w *notifWorld) commentWithID(u *user, tid, cid uuid.UUID, body string, mentions ...*user) {
	w.e.t.Helper()
	w.e.must(w.e.do(http.MethodPost, "/api/threads/"+tid.String()+"/comments", u,
		map[string]any{"id": cid, "body": body, "mentionIds": ids(mentions...)}), http.StatusCreated)
}

func (w *notifWorld) deleteComment(u *user, cid uuid.UUID) {
	w.e.t.Helper()
	w.e.must(w.e.do(http.MethodDelete, "/api/comments/"+cid.String(), u, nil), http.StatusNoContent)
}

func (w *notifWorld) removeMember(admin, target *user) {
	w.e.t.Helper()
	w.e.must(w.e.do(http.MethodDelete, "/api/projects/"+w.pid.String()+"/members/"+target.id.String(), admin, nil), http.StatusNoContent)
}

// Comment bị xoá và người đã rời project biến mất khỏi danh sách và số chưa đọc; được mời lại thì hiện lại.
func TestInboxHidesDeletedCommentsAndLeavers(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Ẩn")
	w.thread(w.b, "Nhắc C", w.c)
	_, c2 := w.thread(w.b, "Nhắc C lần hai", w.c)
	tid, _ := w.thread(w.b, "Nhắc D", w.d)
	w.reply(w.b, tid, "Nhắc D lần nữa", w.d)
	if got := e.inbox(w.c, w.d); got[0] != 2 || got[1] != 2 {
		t.Fatalf("chuẩn bị: hộp C, D = %v, muốn 2, 2", got)
	}

	w.deleteComment(w.b, c2)
	if got := e.inbox(w.c); got[0] != 1 {
		t.Errorf("sau khi xoá comment: C còn %d chưa đọc, muốn 1", got[0])
	}

	w.removeMember(w.a, w.d)
	if got := e.notifs(w.d); got.Unread != 0 || len(got.Items) != 0 {
		t.Errorf("người đã rời project vẫn thấy hộp: %+v", got)
	}

	w.e.addMember(w.pid, w.d, "member") // mời lại qua SQL: API mời đi kèm email, không cần ở đây
	if got := e.inbox(w.d); got[0] != 2 {
		t.Errorf("được thêm lại: D còn %d chưa đọc, muốn 2 (thông báo cũ hiện lại)", got[0])
	}
}

// ID của người khác trong POST /read không có tác dụng; ID của chính mình thì đánh dấu được.
func TestMarkReadIgnoresOthersIDs(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Đọc")
	w.thread(w.b, "Nhắc A", w.a)
	w.thread(w.b, "Nhắc C", w.c)
	idA := e.notifs(w.a).Items[0].ID
	idC := e.notifs(w.c).Items[0].ID

	// A có hai thông báo (thread của B mở, và thread thứ hai): C đánh dấu một ID của A thì không đổi gì.
	e.must(e.do(http.MethodPost, "/api/notifications/read", w.c, map[string]any{"ids": []uuid.UUID{idA}}), http.StatusNoContent)
	if got := e.inbox(w.a, w.c); got[0] != 2 || got[1] != 1 {
		t.Errorf("C đánh dấu ID của A: hộp A, C = %v, muốn 2, 1", got)
	}
	e.must(e.do(http.MethodPost, "/api/notifications/read", w.a, map[string]any{"ids": []uuid.UUID{idA}}), http.StatusNoContent)
	if got := e.inbox(w.a); got[0] != 1 {
		t.Errorf("A đánh dấu ID của chính mình: còn %d chưa đọc, muốn 1", got[0])
	}
	e.must(e.do(http.MethodPost, "/api/notifications/read", w.c, map[string]any{"ids": []uuid.UUID{idC}}), http.StatusNoContent)
	if got := e.inbox(w.c); got[0] != 0 {
		t.Errorf("C đánh dấu ID của mình: còn %d chưa đọc", got[0])
	}
}

// upTo đánh dấu mọi thông báo cũ hơn hoặc bằng mốc, không đụng thông báo mới hơn. Mốc là nguyên văn createdAt.
func TestMarkReadUpToKeepsNewerItems(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Mốc")
	w.thread(w.b, "Nhắc A lần một", w.a)
	mark := e.notifs(w.a).Items[0].CreatedAt
	w.thread(w.b, "Nhắc A lần hai", w.a)

	e.must(e.do(http.MethodPost, "/api/notifications/read", w.a, map[string]any{"upTo": mark}), http.StatusNoContent)
	got := e.notifs(w.a)
	if got.Unread != 1 {
		t.Fatalf("sau upTo: còn %d chưa đọc, muốn 1", got.Unread)
	}
	if got.Items[0].Read || got.Items[0].CreatedAt == mark {
		t.Errorf("mục mới nhất bị đánh dấu đọc: %+v", got.Items[0])
	}
	if !got.Items[1].Read {
		t.Errorf("mục cũ hơn mốc chưa được đánh dấu đọc: %+v", got.Items[1])
	}
}

// Body sai: không có gì hoặc cả hai, upTo không phải thời gian, ids rỗng, quá 50 hoặc null: 400.
func TestMarkReadBodyValidation(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Kiểm tra")
	w.thread(w.b, "Nhắc A", w.a)
	mark := e.notifs(w.a).Items[0].CreatedAt
	many := make([]uuid.UUID, 51)
	for i := range many {
		many[i] = uuid.New()
	}
	for name, body := range map[string]any{
		"rỗng":           map[string]any{},
		"cả hai":         map[string]any{"ids": []uuid.UUID{uuid.New()}, "upTo": mark},
		"upTo sai":       map[string]any{"upTo": "khong-phai-thoi-gian"},
		"ids rỗng":       map[string]any{"ids": []uuid.UUID{}},
		"ids null":       map[string]any{"ids": nil},
		"quá 50 ID":      map[string]any{"ids": many},
		"ids không UUID": map[string]any{"ids": []string{"khong-phai-uuid"}},
	} {
		if r := e.do(http.MethodPost, "/api/notifications/read", w.a, body); r.status != http.StatusBadRequest {
			t.Errorf("%s: HTTP %d, muốn 400: %s", name, r.status, r.body)
		}
	}
	if got := e.inbox(w.a); got[0] != 1 {
		t.Errorf("body sai vẫn đánh dấu đọc: còn %d chưa đọc", got[0])
	}
}

// Gửi lại đúng cùng ID comment (retry) không tạo thêm dòng thông báo.
func TestResentCommentDoesNotDuplicateNotification(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Gửi lại")
	tid, cid := uuid.New(), uuid.New()
	body := newThreadBody(tid, cid, w.vid, "Nhắc A", ids(w.a))
	e.must(e.do(http.MethodPost, "/api/documents/"+w.did.String()+"/threads", w.b, body), http.StatusCreated)
	r := e.do(http.MethodPost, "/api/documents/"+w.did.String()+"/threads", w.b, body)
	if r.status != http.StatusOK && r.status != http.StatusCreated {
		t.Fatalf("gửi lại: HTTP %d %s", r.status, r.body)
	}
	if n := query[int](e, `select count(*) from notifications where comment_id=$1 and user_id=$2`, cid, w.a.id); n != 1 {
		t.Errorf("số dòng thông báo cho cùng comment và người nhận: %d, muốn 1", n)
	}
	if got := e.inbox(w.a); got[0] != 1 {
		t.Errorf("hộp A: %d chưa đọc, muốn 1", got[0])
	}
}

// Sửa comment để nhắc một người đã có thông báo (từ reply) thì dòng cũ thành mention và chưa đọc.
func TestEditMentionRevivesReadNotification(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Sửa để nhắc")
	tid, _ := w.thread(w.b, "Mở đầu")
	w.reply(w.c, tid, "C vào thread")
	x := uuid.New()
	w.commentWithID(w.d, tid, x, "D nói gì đó")

	before := e.notifs(w.c)
	if before.Unread != 1 || before.Items[0].Kind != "reply" {
		t.Fatalf("chuẩn bị: hộp C = %+v, muốn một reply chưa đọc", before)
	}
	e.must(e.do(http.MethodPost, "/api/notifications/read", w.c, map[string]any{"ids": []uuid.UUID{before.Items[0].ID}}), http.StatusNoContent)

	e.must(e.do(http.MethodPatch, "/api/comments/"+x.String(), w.d,
		map[string]any{"body": "D nói gì đó, nhắc C", "mentionIds": ids(w.c)}), http.StatusOK)
	after := e.notifs(w.c)
	if after.Unread != 1 {
		t.Fatalf("sau khi sửa để nhắc: C còn %d chưa đọc, muốn 1", after.Unread)
	}
	if after.Items[0].ID != before.Items[0].ID || after.Items[0].Kind != "mention" || after.Items[0].Read {
		t.Errorf("dòng cũ không được đặt lại thành mention chưa đọc: %+v", after.Items[0])
	}
}

// Version mới: mọi tác giả comment còn sống, còn là thành viên, trừ người upload. Người chỉ có comment đã xoá,
// người đã rời project, và người upload thì không nhận.
func TestVersionNotifiesLiveCommentAuthorsOnly(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Version")
	tid, _ := w.thread(w.b, "Mở đầu")
	w.reply(w.c, tid, "C trả lời")
	dcid := uuid.New()
	w.commentWithID(w.d, tid, dcid, "D trả lời rồi xoá")
	w.deleteComment(w.d, dcid)
	w.reply(w.a, tid, "A cũng trả lời (là người upload)")
	w.removeMember(w.a, w.c)

	e.must(e.do(http.MethodPost, "/api/documents/"+w.did.String()+"/versions", w.a,
		file{"bao-cao.md", []byte("# Báo cáo\n\nBản mới.\n")}), http.StatusCreated)

	versionsOf := func(u *user) []int {
		var out []int
		for _, it := range e.notifs(u).Items {
			if it.Kind == "version" {
				if it.VersionNumber == nil || it.ThreadID != nil {
					t.Fatalf("mục version sai hình dạng: %+v", it)
				}
				out = append(out, *it.VersionNumber)
			}
		}
		return out
	}
	if got := versionsOf(w.b); fmt.Sprint(got) != "[2]" {
		t.Errorf("B (tác giả comment sống): version %v, muốn [2]", got)
	}
	for name, u := range map[string]*user{"A (người upload)": w.a, "C (đã rời)": w.c, "D (comment đã xoá)": w.d} {
		if got := versionsOf(u); len(got) != 0 {
			t.Errorf("%s nhận thông báo version: %v", name, got)
		}
	}
}

// Đọc danh sách không lộ thông báo của project khác: người ngoài không thấy gì.
func TestNotificationsOnlyForRecipient(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Riêng tư")
	w.thread(w.b, "Nhắc C", w.c)
	stranger := e.newUser("Người lạ")
	if got := e.notifs(stranger); got.Unread != 0 || len(got.Items) != 0 {
		t.Errorf("người lạ thấy thông báo: %+v", got)
	}
	if !strings.HasPrefix(e.notifs(w.c).Items[0].Excerpt, "Nhắc C") {
		t.Errorf("đoạn trích thông báo không khớp comment")
	}
}
