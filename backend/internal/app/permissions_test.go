package app_test

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/google/uuid"
)

// Bốn vai theo SPEC mục 3. Chỉ số dùng làm khoá của expect.
const (
	anon = iota
	outsider
	member
	admin
)

var roleNames = [4]string{"anon", "outsider", "member", "admin"}

type expect struct {
	status int
	code   string
}

func ok(status int) expect { return expect{status: status} }

var (
	e401          = expect{http.StatusUnauthorized, "UNAUTHENTICATED"}
	e404          = expect{http.StatusNotFound, "NOT_FOUND"}
	e403          = expect{http.StatusForbidden, "FORBIDDEN"}
	emailMismatch = expect{http.StatusForbidden, "EMAIL_MISMATCH"}
	lastAdmin     = expect{http.StatusConflict, "LAST_ADMIN"}
)

// fixture là một project đầy đủ vai trò, dựng mới cho từng ca để thao tác phá huỷ không ảnh hưởng ca khác.
type fixture struct {
	name                         string
	pid, docID, versionID        uuid.UUID
	threadID, commentID, invID   uuid.UUID
	replyID                      uuid.UUID // trả lời của admin/target, không phải của member
	inviteEmail, inviteToken     string
	admin, member, target, other *user
}

func (f *fixture) as(role int) *user {
	switch role {
	case outsider:
		return f.other
	case member:
		return f.member
	case admin:
		return f.admin
	}
	return nil
}

func (e *env) newFixture() *fixture {
	e.t.Helper()
	f := &fixture{name: "Dự án mẫu"}
	f.admin = e.newUser("Quản trị")
	f.pid = e.newProject(f.admin, f.name)
	f.member = e.newUser("Thành viên")
	f.target = e.newUser("Mục tiêu")
	f.other = e.newUser("Người ngoài")
	e.addMember(f.pid, f.member, "member")
	e.addMember(f.pid, f.target, "member")
	f.docID, f.versionID = e.uploadDoc(f.admin, f.pid, "tai-lieu.md", "# Tiêu đề\n\nĐoạn văn thử nghiệm.\n\n![Minh hoạ](anh.png)\n")
	f.threadID, f.commentID = e.thread(f.member, f.docID, f.versionID, "Bình luận mẫu")
	f.replyID = uuid.New()
	e.must(e.do(http.MethodPost, "/api/threads/"+f.threadID.String()+"/comments", f.target,
		map[string]any{"id": f.replyID, "body": "Trả lời của người khác", "mentionIds": []uuid.UUID{}}), http.StatusCreated)
	f.inviteEmail = randEmail()
	f.invID, f.inviteToken = e.invite(f.admin, f.pid, f.inviteEmail)
	return f
}

type request func(f *fixture, u *user) (method, path string, body any)

type endpoint struct {
	name string
	req  request
	want [4]expect // theo thứ tự anon, outsider, member, admin
}

func pp(f *fixture, suffix string) string { return "/api/projects/" + f.pid.String() + suffix }

func newThread(f *fixture) any {
	return newThreadBody(uuid.New(), uuid.New(), f.versionID, "Thread mới", nil)
}

// endpoints là mọi endpoint cần đăng nhập và có phạm vi project/tài liệu/comment (ARCHITECTURE mục 5).
var endpoints = []endpoint{
	{"GET /api/projects/{id}", func(f *fixture, u *user) (string, string, any) {
		return http.MethodGet, pp(f, ""), nil
	}, [4]expect{anon: e401, outsider: e404, member: ok(200), admin: ok(200)}},

	{"PATCH /api/projects/{id}", func(f *fixture, u *user) (string, string, any) {
		return http.MethodPatch, pp(f, ""), map[string]string{"name": "Đổi tên"}
	}, [4]expect{anon: e401, outsider: e404, member: e403, admin: ok(200)}},

	{"DELETE /api/projects/{id}", func(f *fixture, u *user) (string, string, any) {
		return http.MethodDelete, pp(f, ""), map[string]string{"confirmName": f.name}
	}, [4]expect{anon: e401, outsider: e404, member: e403, admin: ok(204)}},

	{"GET /api/projects/{id}/members", func(f *fixture, u *user) (string, string, any) {
		return http.MethodGet, pp(f, "/members"), nil
	}, [4]expect{anon: e401, outsider: e404, member: ok(200), admin: ok(200)}},

	{"PATCH /api/projects/{id}/members/{userId} (đổi vai trò)", func(f *fixture, u *user) (string, string, any) {
		return http.MethodPatch, pp(f, "/members/"+f.target.id.String()), map[string]string{"role": "admin"}
	}, [4]expect{anon: e401, outsider: e404, member: e403, admin: ok(200)}},

	{"DELETE /api/projects/{id}/members/{userId} (xoá người khác)", func(f *fixture, u *user) (string, string, any) {
		return http.MethodDelete, pp(f, "/members/"+f.target.id.String()), nil
	}, [4]expect{anon: e401, outsider: e404, member: e403, admin: ok(204)}},

	{"DELETE /api/projects/{id}/members/{userId} (tự rời)", func(f *fixture, u *user) (string, string, any) {
		id := f.target.id // ca khách: 401 trước khi tới đây
		if u != nil {
			id = u.id
		}
		return http.MethodDelete, pp(f, "/members/"+id.String()), nil
	}, [4]expect{anon: e401, outsider: e404, member: ok(204), admin: lastAdmin}},

	{"PATCH /api/projects/{id}/notifications", func(f *fixture, u *user) (string, string, any) {
		return http.MethodPatch, pp(f, "/notifications"), map[string]bool{"emailEnabled": false}
	}, [4]expect{anon: e401, outsider: e404, member: ok(204), admin: ok(204)}},

	{"GET /api/projects/{id}/invitations", func(f *fixture, u *user) (string, string, any) {
		return http.MethodGet, pp(f, "/invitations"), nil
	}, [4]expect{anon: e401, outsider: e404, member: e403, admin: ok(200)}},

	{"POST /api/projects/{id}/invitations", func(f *fixture, u *user) (string, string, any) {
		return http.MethodPost, pp(f, "/invitations"), map[string]any{"emails": []string{randEmail()}, "role": "member"}
	}, [4]expect{anon: e401, outsider: e404, member: e403, admin: ok(200)}},

	{"POST /api/invitations/{id}/resend", func(f *fixture, u *user) (string, string, any) {
		return http.MethodPost, "/api/invitations/" + f.invID.String() + "/resend", nil
	}, [4]expect{anon: e401, outsider: e404, member: e403, admin: ok(200)}},

	{"DELETE /api/invitations/{id}", func(f *fixture, u *user) (string, string, any) {
		return http.MethodDelete, "/api/invitations/" + f.invID.String(), nil
	}, [4]expect{anon: e401, outsider: e404, member: e403, admin: ok(204)}},

	// Người có email khác với lời mời: 403 EMAIL_MISMATCH. Ca nhận đúng email nằm trong test lời mời.
	{"POST /api/invitations/accept", func(f *fixture, u *user) (string, string, any) {
		return http.MethodPost, "/api/invitations/accept", map[string]string{"token": f.inviteToken}
	}, [4]expect{anon: e401, outsider: emailMismatch, member: emailMismatch, admin: emailMismatch}},

	{"GET /api/projects/{id}/documents", func(f *fixture, u *user) (string, string, any) {
		return http.MethodGet, pp(f, "/documents"), nil
	}, [4]expect{anon: e401, outsider: e404, member: ok(200), admin: ok(200)}},

	{"POST /api/projects/{id}/documents", func(f *fixture, u *user) (string, string, any) {
		return http.MethodPost, pp(f, "/documents"), file{"moi.md", []byte("# Mới\n\nNội dung")}
	}, [4]expect{anon: e401, outsider: e404, member: e403, admin: ok(201)}},

	{"GET /api/documents/{id}", func(f *fixture, u *user) (string, string, any) {
		return http.MethodGet, "/api/documents/" + f.docID.String(), nil
	}, [4]expect{anon: e401, outsider: e404, member: ok(200), admin: ok(200)}},

	{"PATCH /api/documents/{id}", func(f *fixture, u *user) (string, string, any) {
		return http.MethodPatch, "/api/documents/" + f.docID.String(), map[string]string{"title": "Đổi tiêu đề"}
	}, [4]expect{anon: e401, outsider: e404, member: e403, admin: ok(200)}},

	{"POST /api/documents/{id}/versions", func(f *fixture, u *user) (string, string, any) {
		return http.MethodPost, "/api/documents/" + f.docID.String() + "/versions", file{"v2.md", []byte("# Tiêu đề\n\nBản mới")}
	}, [4]expect{anon: e401, outsider: e404, member: e403, admin: ok(201)}},

	// Ảnh của tài liệu: chỉ admin. Tài liệu trong fixture dùng anh.png nên admin upload được.
	{"POST /api/documents/{id}/images", func(f *fixture, u *user) (string, string, any) {
		return http.MethodPost, "/api/documents/" + f.docID.String() + "/images", file{"anh.png", png(7)}
	}, [4]expect{anon: e401, outsider: e404, member: e403, admin: ok(200)}},

	{"GET /api/documents/{id}/warnings", func(f *fixture, u *user) (string, string, any) {
		return http.MethodGet, "/api/documents/" + f.docID.String() + "/warnings", nil
	}, [4]expect{anon: e401, outsider: e404, member: e403, admin: ok(200)}},

	{"GET /api/versions/{id}/render", func(f *fixture, u *user) (string, string, any) {
		return http.MethodGet, "/api/versions/" + f.versionID.String() + "/render", nil
	}, [4]expect{anon: e401, outsider: e404, member: ok(200), admin: ok(200)}},

	{"GET /api/versions/{id}/download", func(f *fixture, u *user) (string, string, any) {
		return http.MethodGet, "/api/versions/" + f.versionID.String() + "/download", nil
	}, [4]expect{anon: e401, outsider: e404, member: ok(200), admin: ok(200)}},

	{"DELETE /api/documents/{id}", func(f *fixture, u *user) (string, string, any) {
		return http.MethodDelete, "/api/documents/" + f.docID.String(), nil
	}, [4]expect{anon: e401, outsider: e404, member: e403, admin: ok(204)}},

	{"GET /api/documents/{id}/threads", func(f *fixture, u *user) (string, string, any) {
		return http.MethodGet, "/api/documents/" + f.docID.String() + "/threads", nil
	}, [4]expect{anon: e401, outsider: e404, member: ok(200), admin: ok(200)}},

	{"POST /api/documents/{id}/threads", func(f *fixture, u *user) (string, string, any) {
		return http.MethodPost, "/api/documents/" + f.docID.String() + "/threads", newThread(f)
	}, [4]expect{anon: e401, outsider: e404, member: ok(201), admin: ok(201)}},

	{"POST /api/documents/{id}/preview", func(f *fixture, u *user) (string, string, any) {
		return http.MethodPost, "/api/documents/" + f.docID.String() + "/preview?mode=view", file{"x.md", []byte("# Nháp")}
	}, [4]expect{anon: e401, outsider: e404, member: e403, admin: ok(201)}},

	{"POST /api/documents/{id}/threads (đề xuất sửa)", func(f *fixture, u *user) (string, string, any) {
		body := newThreadBody(uuid.New(), uuid.New(), f.versionID, "", nil)
		body["suggestion"] = "đoạn mới"
		return http.MethodPost, "/api/documents/" + f.docID.String() + "/threads", body
	}, [4]expect{anon: e401, outsider: e404, member: ok(201), admin: ok(201)}},

	{"PATCH /api/threads/{id}", func(f *fixture, u *user) (string, string, any) {
		return http.MethodPatch, "/api/threads/" + f.threadID.String(), map[string]bool{"resolved": true}
	}, [4]expect{anon: e401, outsider: e404, member: ok(200), admin: ok(200)}},

	{"POST /api/threads/{id}/comments", func(f *fixture, u *user) (string, string, any) {
		return http.MethodPost, "/api/threads/" + f.threadID.String() + "/comments", map[string]any{"id": uuid.New(), "body": "Trả lời", "mentionIds": []uuid.UUID{}}
	}, [4]expect{anon: e401, outsider: e404, member: ok(201), admin: ok(201)}},

	// Chỉ tác giả sửa được. Admin không phải tác giả nên 403.
	{"PATCH /api/comments/{id}", func(f *fixture, u *user) (string, string, any) {
		return http.MethodPatch, "/api/comments/" + f.commentID.String(), map[string]string{"body": "Đã sửa"}
	}, [4]expect{anon: e401, outsider: e404, member: ok(200), admin: e403}},

	// Tác giả xoá được comment của mình, admin xoá được mọi comment.
	{"DELETE /api/comments/{id}", func(f *fixture, u *user) (string, string, any) {
		return http.MethodDelete, "/api/comments/" + f.commentID.String(), nil
	}, [4]expect{anon: e401, outsider: e404, member: ok(204), admin: ok(204)}},

	// Comment của người khác: member không xoá được (SPEC: "Của mình"), admin xoá được.
	{"DELETE /api/comments/{id} (không phải tác giả)", func(f *fixture, u *user) (string, string, any) {
		return http.MethodDelete, "/api/comments/" + f.replyID.String(), nil
	}, [4]expect{anon: e401, outsider: e404, member: e403, admin: ok(204)}},

	{"PATCH /api/comments/{id} (không phải tác giả)", func(f *fixture, u *user) (string, string, any) {
		return http.MethodPatch, "/api/comments/" + f.replyID.String(), map[string]string{"body": "Sửa hộ"}
	}, [4]expect{anon: e401, outsider: e404, member: e403, admin: e403}},
}

// TestPermissionMatrix chạy mọi endpoint với bốn vai, mỗi ca một fixture mới.
func TestPermissionMatrix(t *testing.T) {
	base := newEnv(t)
	for _, ep := range endpoints {
		for role := anon; role <= admin; role++ {
			t.Run(fmt.Sprintf("%s/%s", ep.name, roleNames[role]), func(t *testing.T) {
				e := base.with(t)
				f := e.newFixture()
				u := f.as(role)
				method, path, body := ep.req(f, u)
				got := e.do(method, path, u, body)
				want := ep.want[role]
				if got.status != want.status || (want.code != "" && got.code() != want.code) {
					t.Fatalf("%s %s: HTTP %d %q, muốn %d %s: %s", method, path, got.status, got.code(), want.status, want.code, got.body)
				}
			})
		}
	}
}

// TestLoggedInOnlyEndpoints: các endpoint không gắn với project. Người ngoài vẫn được dùng.
func TestLoggedInOnlyEndpoints(t *testing.T) {
	e := newEnv(t)
	u := e.newUser("Bất kỳ ai")
	cases := []struct {
		method, path string
		body         any
		want         int
	}{
		{http.MethodGet, "/api/auth/me", nil, 200},
		{http.MethodGet, "/api/projects", nil, 200},
		{http.MethodPost, "/api/projects", map[string]string{"name": "Mới"}, 201},
		{http.MethodPatch, "/api/auth/me", map[string]string{"name": "Tên mới"}, 200},
		{http.MethodGet, "/api/auth/me/deletion", nil, 200},
		{http.MethodGet, "/api/invitations", nil, 200},
		{http.MethodPost, "/api/invitations/decline", map[string]string{"token": "khong-ton-tai"}, 410},
		{http.MethodPost, "/api/invitations/" + uuid.NewString() + "/decline", nil, 404},
		{http.MethodGet, "/api/notifications", nil, 200},
		{http.MethodPost, "/api/notifications/read", map[string][]string{"ids": {}}, 400},
	}
	for _, c := range cases {
		if got := e.do(c.method, c.path, nil, c.body); got.status != 401 || got.code() != "UNAUTHENTICATED" {
			t.Errorf("%s %s khách: HTTP %d, muốn 401", c.method, c.path, got.status)
		}
		if got := e.do(c.method, c.path, u, c.body); got.status != c.want {
			t.Errorf("%s %s đã đăng nhập: HTTP %d %s, muốn %d", c.method, c.path, got.status, got.body, c.want)
		}
	}
	// Xoá tài khoản: khách bị 401; người đã đăng nhập thì để test riêng (account_test.go) vì xoá là không đảo ngược.
	if got := e.do(http.MethodDelete, "/api/auth/me", nil, map[string]any{"confirmEmail": u.email, "deletingIds": []string{}}); got.status != 401 || got.code() != "UNAUTHENTICATED" {
		t.Errorf("DELETE /api/auth/me khách: HTTP %d, muốn 401", got.status)
	}
}

// TestMalformedAndMissingIDs: ID sai định dạng hoặc không tồn tại đều là 404, kể cả với admin.
func TestMalformedAndMissingIDs(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	for _, path := range []string{
		"/api/projects/khong-phai-uuid",
		"/api/projects/" + uuid.NewString(),
		"/api/documents/khong-phai-uuid/threads",
		"/api/documents/" + uuid.NewString() + "/threads",
		"/api/versions/" + uuid.NewString() + "/render",
		"/api/comments/" + uuid.NewString(),
		"/api/previews/" + uuid.NewString() + "/render",
	} {
		got := e.do(http.MethodGet, path, f.admin, nil)
		if got.status != 404 || got.code() != "NOT_FOUND" {
			t.Errorf("GET %s: HTTP %d %s, muốn 404 NOT_FOUND", path, got.status, got.body)
		}
	}
}
