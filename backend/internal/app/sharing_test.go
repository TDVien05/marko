package app_test

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

// Chia sẻ từng tài liệu (plan mục 8, ca 1–16). Ma trận vai trò đầy đủ nằm ở TestDocumentRoleMatrix (permissions_test.go).

func docURL(docID uuid.UUID) string { return "/api/documents/" + docID.String() }

// detail là phần đọc của GET /api/documents/{id}.
type detail struct {
	Role            string `json:"role"`
	CanShare        bool   `json:"canShare"`
	LinkRole        string `json:"linkRole"`
	OpenThreadCount int    `json:"openThreadCount"`
	UpdatedBy       any    `json:"updatedBy"`
	Project         any    `json:"project"`
	Versions        []struct {
		ID         uuid.UUID `json:"id"`
		Number     int       `json:"number"`
		UploadedBy any       `json:"uploadedBy"`
	} `json:"versions"`
}

type shareJSON struct {
	Email      string `json:"email"`
	Role       string `json:"role"`
	SendFailed bool   `json:"sendFailed"`
}

type sharingJSON struct {
	LinkRole string           `json:"linkRole"`
	Members  []map[string]any `json:"members"`
	Shares   []shareJSON      `json:"shares"`
}

type shareResult struct {
	Email  string `json:"email"`
	Status string `json:"status"`
}

// docGet đọc chi tiết tài liệu, phải thành công.
func (e *env) docGet(u *user, docID uuid.UUID) detail {
	e.t.Helper()
	return decode[detail](e.t, e.must(e.do(http.MethodGet, docURL(docID), u, nil), http.StatusOK))
}

func (e *env) sharing(u *user, docID uuid.UUID) sharingJSON {
	e.t.Helper()
	return decode[sharingJSON](e.t, e.must(e.do(http.MethodGet, docURL(docID)+"/sharing", u, nil), http.StatusOK))
}

// addShares gửi POST shares (phải 200) và trả về kết quả từng email.
func (e *env) addShares(u *user, docID uuid.UUID, role string, emails ...string) []shareResult {
	e.t.Helper()
	r := e.must(e.do(http.MethodPost, docURL(docID)+"/shares", u, map[string]any{"emails": emails, "role": role}), http.StatusOK)
	return decode[struct {
		Results []shareResult `json:"results"`
	}](e.t, r).Results
}

// grant ghi thẳng quyền đích danh vào database, không gửi email và không qua hạn mức mời.
func (e *env) grant(docID uuid.UUID, u *user, role string) {
	e.t.Helper()
	e.exec(`insert into document_shares (document_id,email,role) values ($1,$2,$3)`, docID, u.email, role)
}

func (e *env) setLink(u *user, docID uuid.UUID, role string) {
	e.t.Helper()
	e.must(e.do(http.MethodPatch, docURL(docID)+"/link", u, map[string]string{"role": role}), http.StatusOK)
}

// newVersion thêm version mới (phải 201) rồi trả về ID của bản mới nhất.
func (e *env) newVersion(u *user, docID uuid.UUID, content string) uuid.UUID {
	e.t.Helper()
	e.must(e.do(http.MethodPost, docURL(docID)+"/versions", u, file{"ban-moi.md", []byte(content)}), http.StatusCreated)
	return query[uuid.UUID](e, `select id from document_versions where document_id=$1 order by number desc limit 1`, docID)
}

// expectErr kiểm tra cả mã HTTP lẫn error.code.
func expectErr(t *testing.T, r resp, status int, code string) {
	t.Helper()
	if r.status != status || r.code() != code {
		t.Fatalf("HTTP %d %q, muốn %d %s: %s", r.status, r.code(), status, code, r.body)
	}
}

// 1. Vai trò thực là lớn nhất trong ba nguồn: project, lời mời đích danh, link.
func TestEffectiveRoleIsTheHighestSource(t *testing.T) {
	e := newEnv(t)
	admin, member, outsider := e.newUser("Quản trị"), e.newUser("Thành viên"), e.newUser("Người ngoài")
	pid := e.newProject(admin, "Vai trò")
	e.addMember(pid, member, "member")
	docID, _ := e.uploadDoc(admin, pid, "vai-tro.md", "# Vai trò\n\nđoạn\n")
	e.grant(docID, member, "viewer")
	e.grant(docID, admin, "viewer")
	e.grant(docID, outsider, "viewer")

	if d := e.docGet(member, docID); d.Role != "commenter" || d.CanShare || d.Project == nil {
		t.Fatalf("thành viên có thêm lời mời viewer: %+v, muốn commenter", d)
	}
	if d := e.docGet(admin, docID); d.Role != "owner" || !d.CanShare {
		t.Fatalf("admin có thêm lời mời viewer: %+v, muốn owner", d)
	}
	// Người xem đích danh + link editor (link này cũng cho thành viên nên đặt sau khi kiểm tra họ).
	e.setLink(admin, docID, "editor")
	if d := e.docGet(outsider, docID); d.Role != "editor" || d.CanShare || d.Project != nil {
		t.Fatalf("người xem đích danh + link editor: %+v, muốn editor không chia sẻ được", d)
	}
}

// 2. Tài liệu mới là restricted. Khách nhận đúng một 401 với ID có thật, ID không tồn tại và bản cũ có link.
func TestGuestGetsOneUnauthorizedBody(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Khách")
	docID, v1 := e.uploadDoc(admin, pid, "khach.md", "# Khách\n\nđoạn\n")
	if d := e.docGet(admin, docID); d.LinkRole != "restricted" {
		t.Fatalf("tài liệu mới: linkRole %q, muốn restricted", d.LinkRole)
	}
	real := e.do(http.MethodGet, docURL(docID), nil, nil)
	ghost := e.do(http.MethodGet, docURL(uuid.New()), nil, nil)
	for _, r := range []resp{real, ghost} {
		expectErr(t, r, http.StatusUnauthorized, "UNAUTHENTICATED")
		if string(r.body) != string(real.body) {
			t.Fatalf("body khách khác nhau: %s và %s", real.body, r.body)
		}
	}

	e.setLink(admin, docID, "viewer")
	v2 := e.newVersion(admin, docID, "# Khách\n\nBản mới\n")
	old := e.do(http.MethodGet, "/api/versions/"+v1.String()+"/render", nil, nil)
	expectErr(t, old, http.StatusUnauthorized, "UNAUTHENTICATED")
	if string(old.body) != string(real.body) {
		t.Fatalf("bản cũ có link trả body khác: %s", old.body)
	}
	e.must(e.do(http.MethodGet, "/api/versions/"+v2.String()+"/render", nil, nil), http.StatusOK)
	expectErr(t, e.do(http.MethodGet, "/api/documents/khong-phai-uuid", nil, nil), http.StatusNotFound, "NOT_FOUND")
}

// 3. Khách với link viewer, commenter hay editor: vai trò luôn là viewer, mọi endpoint ghi trả 401.
func TestGuestWithLinkIsViewerAndCannotWrite(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	requests := []struct {
		method, path string
		body         any
	}{
		{http.MethodPost, docURL(f.docID) + "/threads", newThreadBody(uuid.New(), uuid.New(), f.versionID, "Khách", nil)},
		{http.MethodPost, "/api/threads/" + f.threadID.String() + "/comments", map[string]any{"id": uuid.New(), "body": "Khách", "mentionIds": []uuid.UUID{}}},
		{http.MethodPatch, "/api/threads/" + f.threadID.String(), map[string]bool{"resolved": true}},
		{http.MethodPatch, "/api/comments/" + f.commentID.String(), map[string]string{"body": "Sửa"}},
		{http.MethodDelete, "/api/comments/" + f.commentID.String(), nil},
		{http.MethodPatch, docURL(f.docID), map[string]string{"title": "Đổi"}},
		{http.MethodPost, docURL(f.docID) + "/versions", file{"v2.md", []byte("# Khách\n")}},
		{http.MethodPost, docURL(f.docID) + "/images", file{"anh.png", png(3)}},
		{http.MethodPost, docURL(f.docID) + "/preview?mode=view", file{"x.md", []byte("# Khách\n")}},
		{http.MethodPost, docURL(f.docID) + "/shares", map[string]any{"emails": []string{randEmail()}, "role": "viewer"}},
		{http.MethodPatch, docURL(f.docID) + "/shares", map[string]string{"email": f.other.email, "role": "editor"}},
		{http.MethodDelete, docURL(f.docID) + "/shares", map[string]string{"email": f.other.email}},
		{http.MethodPatch, docURL(f.docID) + "/link", map[string]string{"role": "restricted"}},
		{http.MethodDelete, docURL(f.docID), nil},
		{http.MethodPost, "/api/threads/" + f.threadID.String() + "/accept?base=" + f.versionID.String(), file{"a.md", []byte("# Khách\n")}},
		{http.MethodGet, docURL(f.docID) + "/threads", nil},
		{http.MethodGet, docURL(f.docID) + "/people", nil},
		{http.MethodGet, docURL(f.docID) + "/sharing", nil},
		{http.MethodGet, docURL(f.docID) + "/warnings", nil},
	}
	for _, link := range []string{"viewer", "commenter", "editor"} {
		e.setLink(f.admin, f.docID, link)
		if d := e.docGet(nil, f.docID); d.Role != "viewer" || d.CanShare || d.LinkRole != link || d.Project != nil {
			t.Fatalf("link %s: khách %+v, muốn viewer không chia sẻ", link, d)
		}
		for _, q := range requests {
			expectErr(t, e.do(q.method, q.path, nil, q.body), http.StatusUnauthorized, "UNAUTHENTICATED")
		}
	}
	if n := count(e, `select count(*) from document_versions where document_id=$1`, f.docID); n != 1 {
		t.Fatalf("khách tạo được version: còn %d version, muốn 1", n)
	}
	if l := query[string](e, `select link_role from documents where id=$1`, f.docID); l != "editor" {
		t.Fatalf("khách đổi được link thành %q, muốn editor", l)
	}
}

// 4. Người xem: một version (bản mới nhất), không thấy người sửa, không đọc được bản cũ, thread hay người.
func TestViewerSeesOnlyLatestVersionAndNoAuthors(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	latest := e.newVersion(f.admin, f.docID, "# Tiêu đề\n\nBản mới\n")
	viewer := e.newUser("Người xem")
	e.grant(f.docID, viewer, "viewer")

	if d := e.docGet(f.admin, f.docID); d.OpenThreadCount != 1 || d.UpdatedBy == nil || len(d.Versions) != 2 {
		t.Fatalf("admin (đối chứng): %+v, muốn 1 thread mở, có người cập nhật, 2 version", d)
	}
	check := func(label string, d detail) {
		t.Helper()
		if d.Role != "viewer" || d.CanShare || d.Project != nil || d.OpenThreadCount != 0 || d.UpdatedBy != nil ||
			len(d.Versions) != 1 || d.Versions[0].ID != latest || d.Versions[0].UploadedBy != nil {
			t.Fatalf("%s: %+v, muốn một version (bản mới nhất), không có người sửa, 0 thread", label, d)
		}
	}
	check("người xem", e.docGet(viewer, f.docID))
	e.setLink(f.admin, f.docID, "viewer")
	check("khách có link", e.docGet(nil, f.docID))

	expectErr(t, e.do(http.MethodGet, docURL(f.docID)+"/threads", viewer, nil), http.StatusForbidden, "FORBIDDEN")
	expectErr(t, e.do(http.MethodGet, docURL(f.docID)+"/people", viewer, nil), http.StatusForbidden, "FORBIDDEN")
	e.must(e.do(http.MethodGet, "/api/versions/"+latest.String()+"/render", viewer, nil), http.StatusOK)
	e.must(e.do(http.MethodGet, "/api/versions/"+latest.String()+"/download", viewer, nil), http.StatusOK)
	expectErr(t, e.do(http.MethodGet, "/api/versions/"+f.versionID.String()+"/render", viewer, nil), http.StatusNotFound, "NOT_FOUND")
	expectErr(t, e.do(http.MethodGet, "/api/versions/"+f.versionID.String()+"/download", viewer, nil), http.StatusNotFound, "NOT_FOUND")
}

// 5. Mời email chưa có tài khoản (gõ chữ hoa), rồi người đó đăng nhập bằng đúng email: vào được ngay.
func TestInviteBeforeAccountThenLogin(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Mời trước")
	docID, _ := e.uploadDoc(admin, pid, "moi-truoc.md", "# Mời\n\nđoạn\n")
	email := randEmail()
	before := len(e.mail.to(email))

	res := e.addShares(admin, docID, "viewer", strings.ToUpper(email))
	if len(res) != 1 || res[0].Email != email || res[0].Status != "sent" {
		t.Fatalf("kết quả mời: %+v, muốn một email chữ thường với trạng thái sent", res)
	}
	mail := e.waitMail(email, before)
	if !strings.Contains(mail.Text, "/p/"+pid.String()+"/d/"+docID.String()) {
		t.Fatalf("email mời thiếu đường dẫn tài liệu: %q", mail.Text)
	}
	expectErr(t, e.do(http.MethodGet, docURL(docID), nil, nil), http.StatusUnauthorized, "UNAUTHENTICATED")

	tok := e.requestLink(email, "/")
	r := e.must(e.verify(tok, "Người mới"), http.StatusOK)
	c := r.cookie("marko_session")
	if c == nil {
		t.Fatal("đăng nhập không có cookie phiên")
	}
	newcomer := &user{email: email, name: "Người mới", cookie: c.Value}
	if d := e.docGet(newcomer, docID); d.Role != "viewer" {
		t.Fatalf("người vừa tạo tài khoản: %+v, muốn viewer", d)
	}
}

// 6. Đổi vai trò, gỡ quyền, tắt link: có hiệu lực ở request kế tiếp, kể cả request có If-None-Match đúng.
func TestRevocationTakesEffectOnNextRequest(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	x := e.newUser("Người được mời")
	e.grant(f.docID, x, "editor")
	render := "/api/versions/" + f.versionID.String() + "/render"

	first := e.must(e.do(http.MethodGet, render, x, nil), http.StatusOK)
	etag := first.header.Get("ETag")
	if etag == "" {
		t.Fatal("trang render không có ETag")
	}
	e.must(e.do(http.MethodPatch, docURL(f.docID)+"/shares", f.admin, map[string]string{"email": x.email, "role": "viewer"}), http.StatusOK)
	if d := e.docGet(x, f.docID); d.Role != "viewer" || d.CanShare {
		t.Fatalf("sau khi đổi vai trò: %+v, muốn viewer", d)
	}

	e.must(e.do(http.MethodDelete, docURL(f.docID)+"/shares", f.admin, map[string]string{"email": x.email}), http.StatusNoContent)
	req := newRequest(http.MethodGet, render, nil)
	req.Header.Set("If-None-Match", etag)
	expectErr(t, e.serve(req, x), http.StatusNotFound, "NOT_FOUND")
	expectErr(t, e.do(http.MethodGet, docURL(f.docID), x, nil), http.StatusNotFound, "NOT_FOUND")

	e.setLink(f.admin, f.docID, "viewer")
	guestTag := e.must(e.do(http.MethodGet, render, nil, nil), http.StatusOK).header.Get("ETag")
	e.setLink(f.admin, f.docID, "restricted")
	req = newRequest(http.MethodGet, render, nil)
	req.Header.Set("If-None-Match", guestTag)
	expectErr(t, e.serve(req, nil), http.StatusUnauthorized, "UNAUTHENTICATED")
}

// 7. Người chỉnh sửa đích danh chia sẻ được; người chỉnh sửa qua link thì không; không gọi được endpoint project nào.
func TestEditorLimits(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	ed := e.newUser("Người chỉnh sửa")
	e.grant(f.docID, ed, "editor")

	e.addShares(ed, f.docID, "viewer", randEmail())
	if s := e.sharing(ed, f.docID); s.LinkRole != "restricted" {
		t.Fatalf("người chỉnh sửa đọc sharing: %+v", s)
	}
	expectErr(t, e.do(http.MethodDelete, docURL(f.docID), ed, nil), http.StatusForbidden, "FORBIDDEN")
	e.must(e.do(http.MethodPatch, docURL(f.docID), ed, map[string]string{"title": "Đổi tên"}), http.StatusOK)

	// Bản xem trước chỉ đọc được bởi người tạo; người tạo mất quyền sửa thì 403, người khác 404.
	pv := decode[idBox](t, e.must(e.do(http.MethodPost, docURL(f.docID)+"/preview?mode=view", ed, file{"x.md", []byte("# Nháp\n")}), http.StatusCreated)).ID
	e.must(e.do(http.MethodGet, "/api/previews/"+pv.String()+"/render", ed, nil), http.StatusOK)
	e.must(e.do(http.MethodPatch, docURL(f.docID)+"/shares", f.admin, map[string]string{"email": ed.email, "role": "viewer"}), http.StatusOK)
	expectErr(t, e.do(http.MethodGet, "/api/previews/"+pv.String()+"/render", ed, nil), http.StatusForbidden, "FORBIDDEN")
	expectErr(t, e.do(http.MethodGet, "/api/previews/"+pv.String()+"/render", f.admin, nil), http.StatusNotFound, "NOT_FOUND")

	for _, path := range []string{"/api/projects/" + f.pid.String(), "/api/projects/" + f.pid.String() + "/members", "/api/projects/" + f.pid.String() + "/documents"} {
		expectErr(t, e.do(http.MethodGet, path, ed, nil), http.StatusNotFound, "NOT_FOUND")
	}

	y := e.newUser("Qua link")
	e.setLink(f.admin, f.docID, "editor")
	if d := e.docGet(y, f.docID); d.Role != "editor" || d.CanShare {
		t.Fatalf("editor qua link: %+v, muốn editor không chia sẻ", d)
	}
	expectErr(t, e.do(http.MethodPost, docURL(f.docID)+"/shares", y, map[string]any{"emails": []string{randEmail()}, "role": "viewer"}), http.StatusForbidden, "FORBIDDEN")
	expectErr(t, e.do(http.MethodGet, docURL(f.docID)+"/sharing", y, nil), http.StatusForbidden, "FORBIDDEN")
	expectErr(t, e.do(http.MethodPatch, docURL(f.docID)+"/link", y, map[string]string{"role": "viewer"}), http.StatusForbidden, "FORBIDDEN")
	expectErr(t, e.do(http.MethodDelete, docURL(f.docID), y, nil), http.StatusForbidden, "FORBIDDEN")
}

// 8. POST shares: sent, invalid, already_member, gộp email trùng, send_failed, giới hạn số lượng, vai trò, hạn mức 100/ngày.
func TestAddSharesResults(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	newcomer := randEmail()
	res := e.addShares(f.admin, f.docID, "viewer", strings.ToUpper(newcomer), "khong-phai-email", f.member.email, " "+newcomer+" ")
	want := []shareResult{{newcomer, "sent"}, {"khong-phai-email", "invalid"}, {f.member.email, "already_member"}}
	if len(res) != len(want) {
		t.Fatalf("kết quả: %+v, muốn %+v (email trùng được gộp)", res, want)
	}
	for i := range want {
		if res[i] != want[i] {
			t.Fatalf("kết quả[%d] = %+v, muốn %+v", i, res[i], want[i])
		}
	}

	// Thành viên được nâng lên editor: vai trò từ project chưa đủ nên ghi và gửi lại.
	if r := e.addShares(f.admin, f.docID, "editor", f.member.email); r[0].Status != "sent" {
		t.Fatalf("nâng thành viên: %+v, muốn sent", r)
	}
	if d := e.docGet(f.member, f.docID); d.Role != "editor" || !d.CanShare {
		t.Fatalf("thành viên sau khi được mời editor: %+v", d)
	}

	// Gửi email lỗi: cột send_failed bật; gửi lại thì tắt.
	failing := randEmail()
	e.mail.setFail(func(to string) bool { return to == failing })
	if r := e.addShares(f.admin, f.docID, "viewer", failing); r[0].Status != "send_failed" {
		t.Fatalf("email lỗi: %+v, muốn send_failed", r)
	}
	if sh := findShare(e.sharing(f.admin, f.docID), failing); sh == nil || !sh.SendFailed {
		t.Fatalf("share sau email lỗi: %+v, muốn sendFailed=true", sh)
	}
	e.mail.setFail(nil)
	if r := e.addShares(f.admin, f.docID, "commenter", failing); r[0].Status != "sent" {
		t.Fatalf("gửi lại: %+v, muốn sent", r)
	}
	if sh := findShare(e.sharing(f.admin, f.docID), failing); sh == nil || sh.SendFailed || sh.Role != "commenter" {
		t.Fatalf("share sau khi gửi lại: %+v, muốn commenter và sendFailed=false", sh)
	}

	bad := []struct {
		name   string
		emails []string
		role   string
	}{
		{"0 email", nil, "viewer"},
		{"21 email", manyEmails(21), "viewer"},
		{"vai trò owner", []string{randEmail()}, "owner"},
		{"vai trò rỗng", []string{randEmail()}, ""},
	}
	for _, b := range bad {
		t.Run(b.name, func(t *testing.T) {
			expectErr(t, e.with(t).do(http.MethodPost, docURL(f.docID)+"/shares", f.admin, map[string]any{"emails": b.emails, "role": b.role}), http.StatusBadRequest, "INVALID_INPUT")
		})
	}

	// Hạn mức 100 email/ngày dùng chung với lời mời project: 19 lời mời project + 80 + 1 = 100, lượt sau bị 429.
	h := e.newUser("Hạn mức")
	p2 := e.newProject(h, "Hạn mức")
	d2, _ := e.uploadDoc(h, p2, "han-muc.md", "# Hạn mức\n\nđoạn\n")
	e.must(e.do(http.MethodPost, "/api/projects/"+p2.String()+"/invitations", h,
		map[string]any{"emails": manyEmails(19), "role": "member"}), http.StatusOK)
	for i := 0; i < 4; i++ {
		e.addShares(h, d2, "viewer", manyEmails(20)...)
	}
	e.addShares(h, d2, "viewer", randEmail())
	last := randEmail()
	expectErr(t, e.do(http.MethodPost, docURL(d2)+"/shares", h, map[string]any{"emails": []string{last}, "role": "viewer"}), http.StatusTooManyRequests, "RATE_LIMITED")
	if n := count(e, `select count(*) from document_shares where document_id=$1 and email=$2`, d2, last); n != 0 {
		t.Fatalf("lượt bị 429 vẫn ghi %d dòng chia sẻ", n)
	}
}

func findShare(s sharingJSON, email string) *shareJSON {
	for i := range s.Shares {
		if s.Shares[i].Email == email {
			return &s.Shares[i]
		}
	}
	return nil
}

// manyEmails tạo n địa chỉ duy nhất.
func manyEmails(n int) []string {
	out := make([]string, n)
	for i := range out {
		out[i] = randEmail()
	}
	return out
}

// 9. Đua: gỡ quyền trong lúc AddVersion đang chờ khoá project. Phải 404 và không có version mới.
func TestRevokeWhileAddVersionWaitsForProjectLock(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	ed := e.newUser("Người chỉnh sửa")
	e.grant(f.docID, ed, "editor")
	before := count(e, `select count(*) from document_versions where document_id=$1`, f.docID)

	// Giữ khoá project như một lần gỡ quyền đang chạy.
	tx, err := e.pool.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	if _, err := tx.Exec(context.Background(), `update projects set updated_at=now() where id=$1`, f.pid); err != nil {
		t.Fatal(err)
	}
	done := make(chan resp, 1)
	go func() {
		done <- e.do(http.MethodPost, docURL(f.docID)+"/versions", ed, file{"v2.md", []byte("# Tiêu đề\n\nBản đua\n")})
	}()
	// Chờ tới khi request thật sự đứng chờ khoá (sau khi render xong), không chỉ là chờ theo thời gian.
	deadline := time.Now().Add(10 * time.Second)
	for count(e, `select count(*) from pg_stat_activity where datname=current_database() and wait_event_type='Lock' and query like 'update projects%'`) == 0 {
		if time.Now().After(deadline) {
			t.Fatal("AddVersion không chờ khoá project")
		}
		time.Sleep(5 * time.Millisecond)
	}
	if _, err := tx.Exec(context.Background(), `delete from document_shares where document_id=$1 and email=$2`, f.docID, ed.email); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
	expectErr(t, <-done, http.StatusNotFound, "NOT_FOUND")
	if after := count(e, `select count(*) from document_versions where document_id=$1`, f.docID); after != before {
		t.Fatalf("version: %d trước, %d sau; muốn không đổi", before, after)
	}
}

// 10. Nhắc tên: người được mời có tài khoản nhận được; người ngoài, viewer và người chỉ có link (viewer) bị bỏ.
func TestMentionsOnlyPeopleWhoCanComment(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	commenter, viewer, linkOnly := e.newUser("Người bình luận"), e.newUser("Người xem"), e.newUser("Chỉ qua link")
	e.grant(f.docID, commenter, "commenter")
	e.grant(f.docID, viewer, "viewer")
	e.setLink(f.admin, f.docID, "viewer")

	body := newThreadBody(uuid.New(), uuid.New(), f.versionID, "Nhắc nhiều người", nil)
	body["mentionIds"] = ids(commenter, viewer, linkOnly, f.other)
	r := e.must(e.do(http.MethodPost, docURL(f.docID)+"/threads", f.admin, body), http.StatusCreated)
	mentions := decode[threadJSON](t, r).Comments[0].Mentions
	if len(mentions) != 1 || mentions[0].ID != commenter.id {
		t.Fatalf("mention sau lọc: %+v, muốn chỉ người bình luận", mentions)
	}
	e.closeApp()
	for _, u := range []*user{viewer, linkOnly, f.other} {
		if n := len(e.mail.to(u.email)); n != 0 {
			t.Errorf("%s bị nhắc vẫn nhận %d email", u.name, n)
		}
	}
	if n := len(e.mail.to(commenter.email)); n != 1 {
		t.Errorf("người bình luận được nhắc nhận %d email, muốn 1", n)
	}
}

// notifItem là phần đọc của hộp thông báo cần cho ca 11 (projectName, documentTitle).
type notifItem struct {
	ProjectName   string `json:"projectName"`
	DocumentTitle string `json:"documentTitle"`
}

func (e *env) notifyItems(u *user) (int, []notifItem) {
	e.t.Helper()
	r := decode[struct {
		Unread int         `json:"unread"`
		Items  []notifItem `json:"items"`
	}](e.t, e.must(e.do(http.MethodGet, "/api/notifications", u, nil), http.StatusOK))
	return r.Unread, r.Items
}

// 11a. Người ngoài project đã bình luận: nhận trả lời và version mới, không có tên project trong hộp và email.
func TestOutsiderGetsRepliesAndVersionsWithoutProjectName(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Thông báo chia sẻ")
	x := e.newUser("Người ngoài")
	e.grant(w.did, x, "commenter")
	tid, _ := w.thread(w.b, "Mở đầu")
	w.reply(x, tid, "Tôi góp ý")
	w.reply(w.b, tid, "Cảm ơn bạn")
	unread, items := e.notifyItems(x)
	if unread != 1 || len(items) != 1 || items[0].ProjectName != "" || items[0].DocumentTitle == "" {
		t.Fatalf("sau trả lời: chưa đọc %d, mục %+v; muốn 1 mục, projectName rỗng", unread, items)
	}

	e.must(e.do(http.MethodPost, docURL(w.did)+"/versions", w.a, file{"v2.md", []byte("# Báo cáo\n\nBản mới\n")}), http.StatusCreated)
	unread, items = e.notifyItems(x)
	if unread != 2 {
		t.Fatalf("sau version mới: chưa đọc %d, muốn 2", unread)
	}
	for _, it := range items {
		if it.ProjectName != "" {
			t.Fatalf("người ngoài thấy tên project %q", it.ProjectName)
		}
	}

	e.closeApp()
	msgs := e.mail.to(x.email)
	if len(msgs) == 0 {
		t.Fatal("người ngoài không nhận email")
	}
	for _, m := range msgs {
		if strings.Contains(m.Text, "Thông báo chia sẻ") {
			t.Errorf("email gửi người ngoài có tên project: %q", m.Text)
		}
		if !strings.Contains(m.Text, "Bạn nhận email này vì tài liệu được chia sẻ với bạn.") {
			t.Errorf("email thiếu chân thư của người ngoài: %q", m.Text)
		}
	}
}

// 11b. Gỡ quyền trước khi email đi: hộp trống, số chưa đọc 0, không có email nào.
func TestRevokedOutsiderLosesInboxAndEmails(t *testing.T) {
	e := newEnv(t)
	w := e.newWorld("Gỡ quyền thông báo")
	x := e.newUser("Người ngoài")
	e.grant(w.did, x, "commenter")
	tid, _ := w.thread(w.b, "Mở đầu")
	w.reply(x, tid, "Góp ý")
	w.reply(w.b, tid, "Trả lời")
	if unread, _ := e.notifyItems(x); unread != 1 {
		t.Fatalf("trước khi gỡ: chưa đọc %d, muốn 1", unread)
	}
	e.must(e.do(http.MethodDelete, docURL(w.did)+"/shares", w.a, map[string]string{"email": x.email}), http.StatusNoContent)
	if unread, items := e.notifyItems(x); unread != 0 || len(items) != 0 {
		t.Fatalf("sau khi gỡ: chưa đọc %d, mục %+v; muốn 0 và rỗng", unread, items)
	}
	w.reply(w.b, tid, "Trả lời sau khi gỡ")
	expectCounts(t, "gỡ quyền trước khi gửi", w.counts(x), 0)
}

// 12a. Xoá tài khoản: người mời bị xoá thì share còn, invited_by thành null; người được mời bị xoá thì share mất.
func TestDeleteAccountCleansShares(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	inviter, invitee := e.newUser("Người mời"), e.newUser("Người được mời")
	e.grant(f.docID, inviter, "editor")
	e.addShares(inviter, f.docID, "commenter", invitee.email)
	if n := count(e, `select count(*) from document_shares where email=$1 and invited_by=$2`, invitee.email, inviter.id); n != 1 {
		t.Fatalf("lời mời chưa ghi người mời: %d dòng", n)
	}

	e.must(e.deleteAccount(inviter, inviter.email, []uuid.UUID{}), http.StatusNoContent)
	if n := count(e, `select count(*) from document_shares where email=$1 and invited_by is null`, invitee.email); n != 1 {
		t.Fatalf("sau khi xoá người mời: %d dòng invited_by null, muốn 1", n)
	}
	e.must(e.deleteAccount(invitee, invitee.email, []uuid.UUID{}), http.StatusNoContent)
	if n := count(e, `select count(*) from document_shares where email=$1`, invitee.email); n != 0 {
		t.Fatalf("sau khi xoá người được mời: còn %d share", n)
	}
}

// 12b. Đua xoá tài khoản của người được mời với trả lời có nhắc họ: không deadlock, không 500. Lặp 20 lần.
func TestDeleteInviteeRacesWithMentionReply(t *testing.T) {
	for i := 0; i < 20; i++ {
		e := newEnv(t)
		a, b := e.newUser("A"), e.newUser("B")
		pid := e.newProject(a, "Đua mời")
		did, vid := e.uploadDoc(a, pid, "dua-moi.md", "# Đua\n\nđoạn\n")
		e.grant(did, b, "commenter")
		tid, _ := e.thread(a, did, vid, "Mở đầu")
		res := race(e,
			func() resp {
				return e.do(http.MethodPost, "/api/threads/"+tid.String()+"/comments", a,
					map[string]any{"id": uuid.New(), "body": "Nhắc B", "mentionIds": []uuid.UUID{b.id}})
			},
			func() resp {
				time.Sleep(time.Duration(i) * 100 * time.Microsecond)
				return e.deleteAccount(b, b.email, []uuid.UUID{})
			})
		for _, r := range res {
			if r.status >= 500 {
				t.Fatalf("lần %d: HTTP %d: %s", i, r.status, r.body)
			}
		}
		if res[1].status != http.StatusNoContent || res[0].status != http.StatusCreated {
			t.Fatalf("lần %d: trả lời HTTP %d, xoá HTTP %d %s; muốn 201 và 204", i, res[0].status, res[1].status, res[1].body)
		}
	}
}

// sharedJSON là một mục của GET /api/documents/shared.
type sharedJSON struct {
	ID        uuid.UUID `json:"id"`
	ProjectID uuid.UUID `json:"projectId"`
	Role      string    `json:"role"`
	SharedBy  *struct {
		ID uuid.UUID `json:"id"`
	} `json:"sharedBy"`
}

// 13. Được chia sẻ với tôi: không có tài liệu của project tôi là thành viên, không có tài liệu chỉ mở qua link, sắp theo lúc chia sẻ.
func TestSharedListHasOnlyForeignInvites(t *testing.T) {
	e := newEnv(t)
	a, x := e.newUser("Chủ P1"), e.newUser("Người nhận")
	p1 := e.newProject(a, "P1")
	e.addMember(p1, x, "member")
	d1, _ := e.uploadDoc(a, p1, "p1.md", "# P1\n\nđoạn\n")
	e.grant(d1, x, "viewer") // là thành viên P1 nên không được liệt kê

	b := e.newUser("Chủ P2")
	p2 := e.newProject(b, "P2")
	d2, _ := e.uploadDoc(b, p2, "p2.md", "# P2\n\nđoạn\n")
	d3, _ := e.uploadDoc(b, p2, "p2b.md", "# P2b\n\nđoạn\n")
	d4, _ := e.uploadDoc(b, p2, "p2c.md", "# P2c\n\nđoạn\n")
	e.setLink(b, d4, "viewer") // chỉ mở qua link: không liệt kê
	e.addShares(b, d2, "viewer", x.email)
	e.addShares(b, d3, "commenter", x.email)

	list := decode[[]sharedJSON](e.t, e.must(e.do(http.MethodGet, "/api/documents/shared", x, nil), http.StatusOK))
	if len(list) != 2 || list[0].ID != d3 || list[1].ID != d2 {
		t.Fatalf("danh sách: %+v, muốn [d3, d2] (mới chia sẻ trước)", list)
	}
	if list[0].Role != "commenter" || list[1].Role != "viewer" || list[0].ProjectID != p2 || list[0].SharedBy == nil || list[0].SharedBy.ID != b.id {
		t.Fatalf("mục đầu: %+v", list[0])
	}
}

// 14. GET sharing: thành viên project không có trường email; người được mời có email.
func TestSharingMembersHaveNoEmail(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	e.addShares(f.admin, f.docID, "viewer", f.other.email)
	s := e.sharing(f.admin, f.docID)

	roles := map[string]string{}
	for _, m := range s.Members {
		if _, has := m["email"]; has {
			t.Fatalf("thành viên project có trường email: %+v", m)
		}
		if id, _ := m["id"].(string); id != "" {
			roles[id] = m["role"].(string)
		}
	}
	if roles[f.admin.id.String()] != "owner" || roles[f.member.id.String()] != "commenter" {
		t.Fatalf("vai trò thành viên: %+v, muốn admin owner và member commenter", roles)
	}
	if sh := findShare(s, f.other.email); sh == nil || sh.Role != "viewer" {
		t.Fatalf("người được mời: %+v, muốn có email và role viewer", s.Shares)
	}
}

// 16. Route mới thiếu Origin: 403 ORIGIN_MISMATCH và không đổi gì. Mọi /api/* có X-Robots-Tag.
func TestSharingRoutesNeedOriginAndNoindex(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	e.grant(f.docID, f.other, "viewer") // để lệnh DELETE thiếu Origin có gì mà xoá
	stranger := randEmail()
	requests := []struct {
		method, path string
		body         any
	}{
		{http.MethodPost, docURL(f.docID) + "/shares", map[string]any{"emails": []string{stranger}, "role": "viewer"}},
		{http.MethodPatch, docURL(f.docID) + "/shares", map[string]string{"email": f.other.email, "role": "editor"}},
		{http.MethodDelete, docURL(f.docID) + "/shares", map[string]string{"email": f.other.email}},
		{http.MethodPatch, docURL(f.docID) + "/link", map[string]string{"role": "viewer"}},
	}
	for _, q := range requests {
		req := newRequest(q.method, q.path, q.body)
		req.Header.Del("Origin")
		expectErr(t, e.serve(req, f.admin), http.StatusForbidden, "ORIGIN_MISMATCH")
	}
	if d := e.docGet(f.admin, f.docID); d.LinkRole != "restricted" {
		t.Fatalf("link đổi dù thiếu Origin: %q", d.LinkRole)
	}
	if n := count(e, `select count(*) from document_shares where document_id=$1`, f.docID); n != 1 {
		t.Fatalf("share đổi dù thiếu Origin: còn %d dòng, muốn 1 (người được mời ở fixture)", n)
	}
	if r := e.must(e.do(http.MethodGet, docURL(f.docID)+"/sharing", f.admin, nil), http.StatusOK); r.header.Get("X-Robots-Tag") != "noindex" {
		t.Fatalf("X-Robots-Tag = %q, muốn noindex", r.header.Get("X-Robots-Tag"))
	}
	if r := e.do(http.MethodGet, docURL(uuid.New()), nil, nil); r.header.Get("X-Robots-Tag") != "noindex" {
		t.Fatalf("lỗi 401 thiếu X-Robots-Tag")
	}
}
