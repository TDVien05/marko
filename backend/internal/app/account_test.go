package app_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

// Tài khoản (AUTH-6, AUTH-7): đổi tên và xoá tài khoản.

type deletionJSON struct {
	Blocking []struct {
		ID   uuid.UUID `json:"id"`
		Name string    `json:"name"`
	} `json:"blocking"`
	Deleting []struct {
		ID   uuid.UUID `json:"id"`
		Name string    `json:"name"`
	} `json:"deleting"`
}

func (e *env) rename(u *user, name string) resp {
	return e.do(http.MethodPatch, "/api/auth/me", u, map[string]string{"name": name})
}

func (e *env) deletion(u *user) deletionJSON {
	return decode[deletionJSON](e.t, e.must(e.do(http.MethodGet, "/api/auth/me/deletion", u, nil), http.StatusOK))
}

func (e *env) deleteAccount(u *user, confirm string, deletingIDs []uuid.UUID) resp {
	return e.do(http.MethodDelete, "/api/auth/me", u, map[string]any{"confirmEmail": confirm, "deletingIds": deletingIDs})
}

// threadAuthors trả về tác giả (null nếu đã xoá tài khoản) của từng comment trong tài liệu, theo thứ tự hiển thị.
func (e *env) threadAuthors(u *user, docID uuid.UUID) []*person {
	e.t.Helper()
	r := e.must(e.do(http.MethodGet, "/api/documents/"+docID.String()+"/threads", u, nil), http.StatusOK)
	var body struct {
		Threads []struct {
			Comments []struct {
				Author *person `json:"author"`
			} `json:"comments"`
		} `json:"threads"`
	}
	if err := json.Unmarshal(r.body, &body); err != nil {
		e.t.Fatalf("JSON threads: %v", err)
	}
	var out []*person
	for _, th := range body.Threads {
		for _, c := range th.Comments {
			out = append(out, c.Author)
		}
	}
	return out
}

type person struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
}

func count(e *env, sql string, args ...any) int {
	e.t.Helper()
	return query[int](e, sql, args...)
}

// Đổi tên: 1 ký tự, 100 ký tự (tính theo ký tự, không theo byte) được; 101 ký tự, rỗng, toàn khoảng trắng bị 400.
func TestRenameLimits(t *testing.T) {
	e := newEnv(t)
	u := e.newUser("Tên cũ")
	for _, tc := range []struct {
		name string
		want int
	}{
		{"A", 200},
		{strings.Repeat("ê", 100), 200},
		{strings.Repeat("ê", 101), 400},
		{"", 400},
		{"   \t ", 400},
	} {
		got := e.rename(u, tc.name)
		if got.status != tc.want {
			t.Errorf("đổi tên %d ký tự: HTTP %d, muốn %d: %s", len([]rune(tc.name)), got.status, tc.want, got.body)
		}
	}
	// Lỗi không được đổi tên: vẫn là 100 ký tự hợp lệ cuối cùng.
	me := decode[struct {
		Name string `json:"name"`
	}](t, e.must(e.me(u), http.StatusOK))
	if me.Name != strings.Repeat("ê", 100) {
		t.Errorf("tên sau các lần lỗi là %q", me.Name)
	}
}

// Tên mới hiện ở thread (comment đã gõ) và danh sách thành viên; tên cũ trong nội dung comment không đổi.
func TestRenameShowsEverywhereButKeepsOldText(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Người A")
	pid := e.newProject(admin, "Đổi tên")
	u := e.newUser("Tên cũ")
	e.addMember(pid, u, "member")
	did, vid := e.uploadDoc(admin, pid, "doc.md", "# Doc\n\nđoạn\n")
	tid, cid := uuid.New(), uuid.New()
	e.must(e.do(http.MethodPost, "/api/documents/"+did.String()+"/threads", u,
		newThreadBody(tid, cid, vid, "Gửi @Tên cũ nhé", nil)), http.StatusCreated)

	e.must(e.rename(u, "Tên mới"), http.StatusOK)

	authors := e.threadAuthors(admin, did)
	if len(authors) != 1 || authors[0] == nil || authors[0].Name != "Tên mới" {
		t.Errorf("tác giả comment sau khi đổi tên: %+v, muốn Tên mới", authors)
	}
	members := decode[[]person](t, e.must(e.do(http.MethodGet, "/api/projects/"+pid.String()+"/members", admin, nil), http.StatusOK))
	found := false
	for _, m := range members {
		if m.ID == u.id {
			found = m.Name == "Tên mới"
		}
	}
	if !found {
		t.Errorf("danh sách thành viên không có tên mới: %+v", members)
	}
	ths := e.listThreads(admin, did)
	if len(ths) != 1 || ths[0].Comments[0].Body != "Gửi @Tên cũ nhé" {
		t.Errorf("nội dung comment bị đổi: %+v", ths)
	}
}

// Xoá tài khoản: email xác nhận sai thì 400 và không xoá gì.
func TestDeleteAccountWrongEmail(t *testing.T) {
	e := newEnv(t)
	u := e.newUser("Sai email")
	e.newProject(u, "Solo")
	r := e.deleteAccount(u, "khong-phai@example.test", nil)
	if r.status != http.StatusBadRequest {
		t.Fatalf("email sai: HTTP %d, muốn 400: %s", r.status, r.body)
	}
	if n := count(e, `select count(*) from users where id=$1`, u.id); n != 1 {
		t.Errorf("tài khoản bị xoá dù email sai")
	}
}

// Xoá tài khoản khi là admin duy nhất của project còn thành viên khác: 409 LAST_ADMIN, tên project trong message.
func TestDeleteAccountBlockedByLastAdmin(t *testing.T) {
	e := newEnv(t)
	u := e.newUser("Admin duy nhất")
	other := e.newUser("Thành viên")
	pid := e.newProject(u, "Không được xoá")
	e.addMember(pid, other, "member")

	dl := e.deletion(u)
	if len(dl.Blocking) != 1 || dl.Blocking[0].ID != pid || len(dl.Deleting) != 0 {
		t.Fatalf("GET deletion: %+v, muốn blocking đúng một project", dl)
	}
	r := e.deleteAccount(u, u.email, nil)
	if r.status != http.StatusConflict || r.code() != "LAST_ADMIN" {
		t.Fatalf("HTTP %d %s, muốn 409 LAST_ADMIN", r.status, r.body)
	}
	if !strings.Contains(string(r.body), "Không được xoá") {
		t.Errorf("message thiếu tên project: %s", r.body)
	}
	if n := count(e, `select count(*) from users where id=$1`, u.id); n != 1 {
		t.Errorf("tài khoản bị xoá dù còn bị chặn")
	}
}

// Project chỉ có mình là thành viên nằm trong danh sách deleting; thiếu deletingIds thì 409 CONFLICT.
func TestDeleteAccountNeedsDeletingIDs(t *testing.T) {
	e := newEnv(t)
	u := e.newUser("Có project riêng")
	pid := e.newProject(u, "Sẽ bị xoá")

	dl := e.deletion(u)
	if len(dl.Deleting) != 1 || dl.Deleting[0].ID != pid || len(dl.Blocking) != 0 {
		t.Fatalf("GET deletion: %+v, muốn deleting đúng một project", dl)
	}
	for _, ids := range [][]uuid.UUID{nil, {}} {
		r := e.deleteAccount(u, u.email, ids)
		if r.status != http.StatusConflict || r.code() != "CONFLICT" {
			t.Fatalf("deletingIds=%v: HTTP %d %s, muốn 409 CONFLICT", ids, r.status, r.body)
		}
	}
	if n := count(e, `select count(*) from projects where id=$1`, pid); n != 1 {
		t.Errorf("project bị xoá dù request bị từ chối")
	}
}

// Xoá thành công: cookie hết hiệu lực, phiên, lời mời và login token theo email mất; comment còn với tác giả null;
// project một mình bị xoá; project có admin khác còn nguyên.
func TestDeleteAccountRemovesEverythingPersonal(t *testing.T) {
	e := newEnv(t)
	u := e.newUser("Sắp xoá")
	other := e.newUser("Người ở lại")
	solo := e.newProject(u, "Một mình")
	shared := e.newProject(other, "Chung")
	e.addMember(shared, u, "member")
	did, vid := e.uploadDoc(other, shared, "chung.md", "# Chung\n\nđoạn\n")
	tid, cid := uuid.New(), uuid.New()
	e.must(e.do(http.MethodPost, "/api/documents/"+did.String()+"/threads", u,
		newThreadBody(tid, cid, vid, "Comment sẽ còn lại", nil)), http.StatusCreated)

	// Lời mời gửi tới email của u (từ project khác), và một login token còn hạn.
	other2 := e.newProject(other, "Mời u")
	e.invite(other, other2, u.email)
	e.requestLink(u.email, "/")
	if n := count(e, `select count(*) from login_tokens where email=$1`, u.email); n == 0 {
		t.Fatal("chuẩn bị: không có login token")
	}

	r := e.deleteAccount(u, u.email, []uuid.UUID{solo})
	if r.status != http.StatusNoContent {
		t.Fatalf("xoá: HTTP %d %s, muốn 204", r.status, r.body)
	}
	if ck := r.cookie("marko_session"); ck == nil || (ck.Value != "" && ck.MaxAge >= 0) {
		t.Errorf("response không xoá cookie phiên: %+v", ck)
	}
	if got := e.me(u); got.status != http.StatusUnauthorized {
		t.Errorf("cookie cũ còn hiệu lực: HTTP %d", got.status)
	}
	checks := []struct {
		label string
		sql   string
		arg   any
	}{
		{"users", `select count(*) from users where id=$1`, u.id},
		{"sessions", `select count(*) from sessions where user_id=$1`, u.id},
		{"memberships", `select count(*) from memberships where user_id=$1`, u.id},
		{"invitations theo email", `select count(*) from invitations where email=$1`, u.email},
		{"login_tokens theo email", `select count(*) from login_tokens where email=$1`, u.email},
		{"project một mình", `select count(*) from projects where id=$1`, solo},
	}
	for _, c := range checks {
		if n := count(e, c.sql, c.arg); n != 0 {
			t.Errorf("%s còn %d dòng sau khi xoá", c.label, n)
		}
	}
	if n := count(e, `select count(*) from projects where id=$1`, shared); n != 1 {
		t.Errorf("project có admin khác bị xoá theo")
	}
	authors := e.threadAuthors(other, did)
	if len(authors) != 1 || authors[0] != nil {
		t.Errorf("comment của người đã xoá: %+v, muốn còn một comment với tác giả null", authors)
	}
	if got := e.listThreads(other, did); len(got) != 1 || got[0].Comments[0].Body != "Comment sẽ còn lại" {
		t.Errorf("comment không còn đúng sau khi xoá tài khoản: %+v", got)
	}
}

// Hai admin cùng xoá tài khoản: một người 204, người kia 409 LAST_ADMIN (người thứ hai thành admin duy nhất của project còn C).
func TestConcurrentDeleteOfTwoAdminsWithMember(t *testing.T) {
	for i := 0; i < 10; i++ {
		e := newEnv(t)
		a, b, c := e.newUser("A"), e.newUser("B"), e.newUser("C")
		pid := e.newProject(a, "Ba người")
		e.addMember(pid, b, "admin")
		e.addMember(pid, c, "member")
		res := race(e,
			func() resp { return e.deleteAccount(a, a.email, nil) },
			func() resp { return e.deleteAccount(b, b.email, nil) })
		if !settled(res, http.StatusNoContent, http.StatusConflict, "LAST_ADMIN") {
			t.Fatalf("lần %d: %d %s / %d %s, muốn một 204 và một 409 LAST_ADMIN", i, res[0].status, res[0].body, res[1].status, res[1].body)
		}
		if n := count(e, `select count(*) from projects where id=$1`, pid); n != 1 {
			t.Fatalf("lần %d: project biến mất", i)
		}
	}
}

// Chỉ còn hai admin, cùng xoá: một 204, một 409 CONFLICT; project còn lại.
func TestConcurrentDeleteOfLastTwo(t *testing.T) {
	for i := 0; i < 10; i++ {
		e := newEnv(t)
		a, b := e.newUser("A"), e.newUser("B")
		pid := e.newProject(a, "Hai người")
		e.addMember(pid, b, "admin")
		res := race(e,
			func() resp { return e.deleteAccount(a, a.email, nil) },
			func() resp { return e.deleteAccount(b, b.email, nil) })
		if !settled(res, http.StatusNoContent, http.StatusConflict, "CONFLICT") {
			t.Fatalf("lần %d: %d %s / %d %s, muốn một 204 và một 409 CONFLICT", i, res[0].status, res[0].body, res[1].status, res[1].body)
		}
		if n := count(e, `select count(*) from projects where id=$1`, pid); n != 1 {
			t.Fatalf("lần %d: project bị xoá khi chưa có ai xác nhận", i)
		}
	}
}

// Xoá tài khoản B trong khi A trả lời có nhắc B: không được có 500. Lặp 20 lần, mỗi lần người mới để không dính rate limit.
func TestDeleteRacesWithMentionReply(t *testing.T) {
	for i := 0; i < 20; i++ {
		e := newEnv(t)
		a, b := e.newUser("A"), e.newUser("B")
		pid := e.newProject(a, "Đua")
		e.addMember(pid, b, "member")
		did, vid := e.uploadDoc(a, pid, "dua.md", "# Đua\n\nđoạn\n")
		tid := uuid.New()
		e.must(e.do(http.MethodPost, "/api/documents/"+did.String()+"/threads", a,
			newThreadBody(tid, uuid.New(), vid, "Mở đầu", nil)), http.StatusCreated)
		// Lệch thời điểm xoá từng lần (0 đến gần 2 ms) để xoá rơi vào các vị trí khác nhau của lượt trả lời.
		res := race(e,
			func() resp {
				return e.do(http.MethodPost, "/api/threads/"+tid.String()+"/comments", a,
					map[string]any{"id": uuid.New(), "body": "Nhắc B", "mentionIds": []uuid.UUID{b.id}})
			},
			func() resp {
				time.Sleep(time.Duration(i) * 100 * time.Microsecond)
				return e.deleteAccount(b, b.email, nil)
			})
		for _, r := range res {
			if r.status >= 500 {
				t.Fatalf("lần %d: HTTP %d: %s", i, r.status, r.body)
			}
		}
		if res[1].status != http.StatusNoContent {
			t.Fatalf("lần %d: xoá B HTTP %d %s", i, res[1].status, res[1].body)
		}
		if res[0].status != http.StatusCreated {
			t.Fatalf("lần %d: trả lời phải được lưu, HTTP %d %s", i, res[0].status, res[0].body)
		}
	}
}

// settled: đúng một request thành công (win), request kia bị từ chối với status và code đã cho.
func settled(res [2]resp, win, lose int, loseCode string) bool {
	w, l := res[0], res[1]
	if w.status != win {
		w, l = l, w
	}
	return w.status == win && l.status == lose && l.code() == loseCode
}
