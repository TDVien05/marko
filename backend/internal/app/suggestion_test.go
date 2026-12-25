package app_test

import (
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
)

type versionJSON struct {
	Version struct {
		ID     uuid.UUID `json:"id"`
		Number int       `json:"number"`
	} `json:"version"`
}

type suggestionJSON struct {
	Suggestion *string `json:"suggestion"`
	Decision   *string `json:"decision"`
	ResolvedAt *string `json:"resolvedAt"`
	ResolvedBy *person `json:"resolvedBy"`
}

func (e *env) suggest(u *user, docID, versionID uuid.UUID, suggestion, body string) (uuid.UUID, uuid.UUID) {
	e.t.Helper()
	tid, cid := uuid.New(), uuid.New()
	in := newThreadBody(tid, cid, versionID, body, nil)
	in["suggestion"] = suggestion
	e.must(e.do(http.MethodPost, "/api/documents/"+docID.String()+"/threads", u, in), http.StatusCreated)
	return tid, cid
}

// save lưu nội dung như trình sửa: có base.
func (e *env) save(u *user, docID, base uuid.UUID, content string) resp {
	return e.do(http.MethodPost, "/api/documents/"+docID.String()+"/versions?base="+base.String(), u, file{"a.md", []byte(content)})
}

func (e *env) acceptThread(u *user, tid, base uuid.UUID, content string) resp {
	return e.do(http.MethodPost, "/api/threads/"+tid.String()+"/accept?base="+base.String(), u, file{"a.md", []byte(content)})
}

func (e *env) reject(u *user, tid uuid.UUID) resp {
	return e.do(http.MethodPost, "/api/threads/"+tid.String()+"/reject", u, nil)
}

func (e *env) suggestion(u *user, docID, tid uuid.UUID) (out suggestionJSON) {
	e.t.Helper()
	type item struct {
		ID uuid.UUID `json:"id"`
		suggestionJSON
	}
	r := decode[struct{ Threads []item }](e.t, e.must(e.do(http.MethodGet, "/api/documents/"+docID.String()+"/threads", u, nil), 200))
	for _, t := range r.Threads {
		if t.ID == tid {
			return t.suggestionJSON
		}
	}
	e.t.Fatalf("không thấy thread %s", tid)
	return
}

func (e *env) versionCount(docID uuid.UUID) int {
	return query[int](e, `select count(*)::int from document_versions where document_id=$1`, docID)
}

func wantCode(t *testing.T, label string, r resp, status int, code string) {
	t.Helper()
	if r.status != status || r.code() != code {
		t.Errorf("%s: HTTP %d %q, muốn %d %q: %s", label, r.status, r.code(), status, code, r.body)
	}
}

func decided(s suggestionJSON) string {
	if s.Decision == nil {
		return ""
	}
	return *s.Decision
}

// Chấp nhận và từ chối theo bốn vai, như bảng endpoints nhưng cần sẵn một đề xuất.
func TestDecideSuggestionPermissions(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	for role, want := range []expect{anon: e401, outsider: e404, member: e403} {
		tid, _ := e.suggest(f.member, f.docID, f.versionID, "đoạn mới", "")
		wantCode(t, roleNames[role]+" chấp nhận", e.acceptThread(f.as(role), tid, f.versionID, "# Đã sửa"), want.status, want.code)
		wantCode(t, roleNames[role]+" từ chối", e.reject(f.as(role), tid), want.status, want.code)
	}
	tid, _ := e.suggest(f.member, f.docID, f.versionID, "đoạn mới", "")
	e.must(e.reject(f.admin, tid), 200)
	tid, _ = e.suggest(f.member, f.docID, f.versionID, "đoạn mới", "")
	e.must(e.acceptThread(f.admin, tid, f.versionID, "# Đã sửa"), 201)
}

func TestSaveWithBase(t *testing.T) {
	w := newEnv(t).newWorld("Lưu")
	e := w.e
	r := e.save(w.a, w.did, w.vid, "# Báo cáo\r\n\r\nĐoạn văn cần xem.\r\n")
	if v := decode[versionJSON](t, e.must(r, 200)); v.Version.ID != w.vid {
		t.Error("nội dung không đổi phải trả version mới nhất")
	}
	v2 := decode[versionJSON](t, e.must(e.save(w.a, w.did, w.vid, "# Hai"), 201)).Version
	if v2.Number != 2 {
		t.Errorf("version %d, muốn 2", v2.Number)
	}
	if again := decode[versionJSON](t, e.must(e.save(w.a, w.did, w.vid, "# Hai"), 200)).Version; again.ID != v2.ID {
		t.Error("gửi lại sau lỗi mạng phải trả version đã tạo")
	}
	wantCode(t, "base cũ", e.save(w.a, w.did, w.vid, "# Ba"), 409, "VERSION_CONFLICT")
	wantCode(t, "base sai", e.do(http.MethodPost, "/api/documents/"+w.did.String()+"/versions?base=x", w.a, file{"a.md", []byte("# x")}), 400, "INVALID_INPUT")
	wantCode(t, "khác loại", e.do(http.MethodPost, "/api/documents/"+w.did.String()+"/versions?base="+v2.ID.String(), w.a, file{"a.html", []byte("<p>x</p>")}), 409, "FORMAT_MISMATCH")
	if n := e.versionCount(w.did); n != 2 {
		t.Errorf("%d version, muốn 2", n)
	}
	// Upload file (không có base) vẫn luôn tạo version, kể cả nội dung trùng.
	e.must(e.do(http.MethodPost, "/api/documents/"+w.did.String()+"/versions", w.a, file{"a.md", []byte("# Hai")}), 201)
}

// raceStatus gọi hai request cùng lúc và trả số request có mã status.
func raceStatus(status int, fs ...func() resp) (n int) {
	var wg sync.WaitGroup
	got := make([]int, len(fs))
	for i, f := range fs {
		wg.Go(func() { got[i] = f().status })
	}
	wg.Wait()
	for _, s := range got {
		if s == status {
			n++
		}
	}
	return
}

func TestConcurrentSaveAndAcceptOnlyOneWins(t *testing.T) {
	w := newEnv(t).newWorld("Đua")
	e := w.e
	e.exec(`update memberships set role='admin' where user_id=$1`, w.b.id)
	if n := raceStatus(201, func() resp { return e.save(w.a, w.did, w.vid, "# A") }, func() resp { return e.save(w.b, w.did, w.vid, "# B") }); n != 1 {
		t.Errorf("%d lần lưu thành công, muốn 1", n)
	}
	base := query[uuid.UUID](e, `select id from document_versions where document_id=$1 and number=2`, w.did)
	tid, _ := e.suggest(w.c, w.did, base, "mới", "")
	if n := raceStatus(201, func() resp { return e.acceptThread(w.a, tid, base, "# C") }, func() resp { return e.acceptThread(w.b, tid, base, "# D") }); n != 1 {
		t.Errorf("%d lần chấp nhận thành công, muốn 1", n)
	}
	if n := e.versionCount(w.did); n != 3 {
		t.Errorf("%d version, muốn 3", n)
	}
}

func TestSuggestionValidation(t *testing.T) {
	w := newEnv(t).newWorld("Kiểm tra")
	e := w.e
	post := func(change func(map[string]any)) resp {
		in := newThreadBody(uuid.New(), uuid.New(), w.vid, "", nil)
		in["suggestion"] = "mới"
		change(in)
		return e.do(http.MethodPost, "/api/documents/"+w.did.String()+"/threads", w.b, in)
	}
	for _, c := range []struct {
		name   string
		change func(map[string]any)
		status int
	}{
		{"2.000 ký tự", func(m map[string]any) { m["suggestion"] = strings.Repeat("ữ", 2000) }, 201},
		{"2.001 ký tự", func(m map[string]any) { m["suggestion"] = strings.Repeat("ữ", 2001) }, 400},
		{"rỗng là xoá đoạn", func(m map[string]any) { m["suggestion"] = "" }, 201},
		{"không có anchor", func(m map[string]any) { m["anchor"] = nil }, 400},
		{"giống đoạn gốc", func(m map[string]any) { m["suggestion"] = "đoạn" }, 400},
		{"có NUL", func(m map[string]any) { m["suggestion"] = "a\x00" }, 400},
		{"comment thường vẫn phải có nội dung", func(m map[string]any) { delete(m, "suggestion") }, 400},
	} {
		if r := post(c.change); r.status != c.status {
			t.Errorf("%s: HTTP %d, muốn %d: %s", c.name, r.status, c.status, r.body)
		}
	}
}

func TestAcceptSuggestion(t *testing.T) {
	w := newEnv(t).newWorld("Chấp nhận")
	e := w.e
	tid, cid := e.suggest(w.b, w.did, w.vid, "câu", "Gọn hơn")
	if s := e.suggestion(w.c, w.did, tid); s.Suggestion == nil || *s.Suggestion != "câu" || s.Decision != nil {
		t.Fatalf("đề xuất mới: %+v", s)
	}
	wantCode(t, "thiếu base", e.do(http.MethodPost, "/api/threads/"+tid.String()+"/accept", w.a, file{"a.md", []byte("# x")}), 400, "INVALID_INPUT")

	v2 := decode[versionJSON](t, e.must(e.save(w.a, w.did, w.vid, "# Hai"), 201)).Version
	wantCode(t, "base cũ", e.acceptThread(w.a, tid, w.vid, "# Ba"), 409, "VERSION_CONFLICT")
	if s := e.suggestion(w.a, w.did, tid); s.Decision != nil || s.ResolvedAt != nil {
		t.Error("xung đột mà thread vẫn bị đánh dấu: hai việc phải cùng một transaction")
	}

	v3 := decode[versionJSON](t, e.must(e.acceptThread(w.a, tid, v2.ID, "# Ba"), 201)).Version
	s := e.suggestion(w.b, w.did, tid)
	if v3.Number != 3 || decided(s) != "accepted" || s.ResolvedAt == nil || s.ResolvedBy == nil || s.ResolvedBy.ID != w.a.id {
		t.Errorf("sau khi chấp nhận: version %d, thread %+v", v3.Number, s)
	}
	if again := decode[versionJSON](t, e.must(e.acceptThread(w.a, tid, v2.ID, "# Ba"), 200)).Version; again.ID != v3.ID {
		t.Error("gửi lại phải trả version đã tạo")
	}
	wantCode(t, "chấp nhận lần hai với nội dung khác", e.acceptThread(w.a, tid, v3.ID, "# Bốn"), 409, "CONFLICT")
	wantCode(t, "từ chối sau khi chấp nhận", e.reject(w.a, tid), 409, "CONFLICT")
	e.must(e.resolve(w.b, tid, false), 200)
	if s := e.suggestion(w.b, w.did, tid); decided(s) != "accepted" || s.ResolvedAt != nil {
		t.Errorf("mở lại thread đã chấp nhận phải giữ quyết định: %+v", s)
	}
	if n := e.versionCount(w.did); n != 3 {
		t.Errorf("%d version, muốn 3", n)
	}

	// Xoá comment mở thread mà thread còn trả lời: nội dung đề xuất cũng phải mất.
	e.must(e.reply(w.c, tid, uuid.New(), "Đồng ý", nil), 201)
	e.must(e.do(http.MethodDelete, "/api/comments/"+cid.String(), w.b, nil), 204)
	if s := e.suggestion(w.a, w.did, tid); s.Suggestion != nil || s.Decision != nil {
		t.Errorf("đề xuất đã rút vẫn còn: %+v", s)
	}
}

func TestRejectAndReopenSuggestion(t *testing.T) {
	w := newEnv(t).newWorld("Từ chối")
	e := w.e
	tid, _ := e.suggest(w.b, w.did, w.vid, "câu", "")
	for range 2 { // gửi lại vẫn 200
		if s := decode[suggestionJSON](t, e.must(e.reject(w.a, tid), 200)); decided(s) != "rejected" || s.ResolvedAt == nil {
			t.Errorf("sau khi từ chối: %+v", s)
		}
	}
	wantCode(t, "chấp nhận sau khi từ chối", e.acceptThread(w.a, tid, w.vid, "# Hai"), 409, "CONFLICT")
	if n := e.versionCount(w.did); n != 1 {
		t.Errorf("%d version, muốn 1", n)
	}
	e.must(e.resolve(w.b, tid, false), 200)
	if s := e.suggestion(w.b, w.did, tid); s.Decision != nil || s.ResolvedAt != nil {
		t.Errorf("mở lại phải xoá quyết định từ chối: %+v", s)
	}
	e.must(e.reject(w.a, tid), 200)
	e.must(e.reply(w.b, tid, uuid.New(), "Xem lại giúp", nil), 201)
	if s := e.suggestion(w.b, w.did, tid); s.Decision != nil {
		t.Error("trả lời làm mở lại thread thì cũng phải xoá quyết định")
	}
	// Resolve thường không áp dụng, không tính là quyết định.
	e.must(e.resolve(w.b, tid, true), 200)
	if s := e.suggestion(w.b, w.did, tid); s.Decision != nil {
		t.Error("resolve thường không phải là quyết định")
	}
	e.must(e.acceptThread(w.a, tid, w.vid, "# Hai"), 201)

	plain, _ := w.thread(w.b, "comment thường")
	wantCode(t, "từ chối comment thường", e.reject(w.a, plain), 400, "INVALID_INPUT")
	base := query[uuid.UUID](e, `select id from document_versions where document_id=$1 and number=2`, w.did)
	wantCode(t, "chấp nhận comment thường", e.acceptThread(w.a, plain, base, "# Ba"), 400, "INVALID_INPUT")
	if n := e.versionCount(w.did); n != 2 {
		t.Errorf("%d version, muốn 2", n)
	}
}

func TestSuggestionNotifiesAllAdmins(t *testing.T) {
	w := newEnv(t).newWorld("Báo admin")
	e := w.e
	e.exec(`update memberships set role='admin' where user_id=$1`, w.c.id) // admin nhưng chưa từng upload
	w.thread(w.b, "comment thường")
	expectCounts(t, "comment thường", e.inbox(w.a, w.b, w.c, w.d), 1, 0, 0, 0)
	e.suggest(w.b, w.did, w.vid, "câu mới", "")
	e.suggest(w.b, w.did, w.vid, "", "")
	expectCounts(t, "đề xuất", e.inbox(w.a, w.b, w.c, w.d), 3, 0, 2, 0)
	items := e.notifs(w.c).Items
	if items[1].Excerpt != "câu mới" || items[0].Excerpt != "Đề xuất xoá đoạn này" || items[0].Kind != "thread" {
		t.Errorf("đoạn trích: %+v", items)
	}
}

func TestSuggestionEmail(t *testing.T) {
	w := newEnv(t).newWorld("Email đề xuất")
	w.e.suggest(w.b, w.did, w.vid, "<b>câu mới</b>", "")
	expectCounts(t, "email đề xuất", w.counts(w.a), 1)
	msg := w.e.mail.to(w.a.email)[0]
	if !strings.Contains(msg.Subject, "đã đề xuất sửa") || !strings.Contains(msg.Text, "Đề xuất sửa thành: <b>câu mới</b>") || strings.Contains(msg.HTML, "<b>câu mới</b>") {
		t.Errorf("email đề xuất: %q\n%s\n%s", msg.Subject, msg.Text, msg.HTML)
	}
}

// Lưu nhiều lần liên tiếp: một thông báo chưa đọc trỏ tới version mới nhất, và không gửi lại email đã gửi.
func TestRepeatedSavesKeepOneNotification(t *testing.T) {
	w := newEnvWithConfig(t, &fakeMailer{}, cfgWithDelay(50*time.Millisecond)).newWorld("Lưu nhiều lần")
	e := w.e
	w.thread(w.b, "góp ý")
	base := w.vid
	save := func(content string) {
		base = decode[versionJSON](t, e.must(e.save(w.a, w.did, base, content), 201)).Version.ID
	}
	save("# 2")
	e.waitMail(w.b.email, 0)
	for _, c := range []string{"# 3", "# 4", "# 5", "# 6"} {
		save(c)
	}
	l := e.notifs(w.b)
	if l.Unread != 1 || len(l.Items) != 1 || l.Items[0].VersionNumber == nil || *l.Items[0].VersionNumber != 6 {
		t.Fatalf("muốn một thông báo ở version 6: %+v", l)
	}
	if n := query[int](e, `select count(*)::int from notifications where user_id=$1 and email_done_at is null`, w.b.id); n != 0 {
		t.Error("thông báo đã gửi email bị đưa lại vào hàng chờ")
	}
	e.must(e.do(http.MethodPost, "/api/notifications/read", w.b, map[string]any{"upTo": l.Items[0].CreatedAt}), 204)
	save("# 7")
	if l := e.notifs(w.b); l.Unread != 1 || len(l.Items) != 2 {
		t.Errorf("đọc rồi thì version sau là thông báo mới: %+v", l)
	}
}

func TestPreview(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	e.addMember(f.pid, e.newUser("Khác"), "admin")
	e.exec(`update memberships set role='admin' where user_id=$1`, f.target.id)
	e.must(e.addImage(f.admin, f.docID, "anh.png", png(7)), 200)
	create := func(u *user, docID uuid.UUID, mode, name, content string) resp {
		return e.do(http.MethodPost, "/api/documents/"+docID.String()+"/preview?mode="+mode, u, file{name, []byte(content)})
	}
	open := func(u *user, r resp) resp {
		id := decode[idBox](t, e.must(r, 201)).ID
		return e.do(http.MethodGet, "/api/previews/"+id.String()+"/render", u, nil)
	}
	r := create(f.admin, f.docID, "view", "a.md", "# Nháp\n\n![x](anh.png)\n")
	page := e.must(open(f.admin, r), 200)
	if !strings.Contains(string(page.body), "Nháp") || !strings.Contains(string(page.body), "data:image/png;base64,") {
		t.Error("bản xem trước thiếu nội dung hoặc ảnh thật")
	}
	saved := e.render(f.admin, f.versionID, "")
	for _, h := range []string{"Content-Security-Policy", "Referrer-Policy", "X-Content-Type-Options", "Content-Type"} {
		if page.header.Get(h) == "" || page.header.Get(h) != saved.header.Get(h) {
			t.Errorf("%s: %q, muốn như trang đọc %q", h, page.header.Get(h), saved.header.Get(h))
		}
	}
	if page.header.Get("Cache-Control") != "no-store" {
		t.Errorf("Cache-Control %q", page.header.Get("Cache-Control"))
	}
	wantCode(t, "admin khác mở", open(f.target, r), 404, "NOT_FOUND")
	wantCode(t, "khách mở", open(nil, r), 401, "UNAUTHENTICATED")
	if n := e.versionCount(f.docID); n != 1 {
		t.Errorf("xem trước tạo ra version: %d", n)
	}
	e.exec(`update memberships set role='member' where user_id=$1 and project_id=$2`, f.admin.id, f.pid)
	wantCode(t, "mất quyền admin", open(f.admin, r), 403, "FORBIDDEN")

	u := f.target
	wantCode(t, "edit với Markdown", create(u, f.docID, "edit", "a.md", "# x"), 400, "INVALID_INPUT")
	wantCode(t, "mode lạ", create(u, f.docID, "x", "a.md", "# x"), 400, "INVALID_INPUT")
	wantCode(t, "khác loại", create(u, f.docID, "view", "a.html", "<p>x"), 409, "FORMAT_MISMATCH")
	wantCode(t, "file rỗng", create(u, f.docID, "view", "a.md", " "), 400, "EMPTY_DOCUMENT")

	htmlID, _ := e.uploadDoc(u, f.pid, "a.html", "<p>gốc</p>")
	page = e.must(open(u, create(u, htmlID, "edit", "a.html", "<p>sửa</p><script>x()</script>")), 200)
	if !strings.Contains(string(page.body), `<p data-marko-e="3:6">sửa</p>`) || strings.Contains(page.header.Get("Content-Security-Policy"), "script-src 'unsafe-inline'") {
		t.Errorf("bản sửa HTML sai: %s", page.header.Get("Content-Security-Policy"))
	}
}
