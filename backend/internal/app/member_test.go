package app_test

import (
	"net/http"
	"sync"
	"testing"

	"github.com/google/uuid"
)

func (e *env) adminCount(pid uuid.UUID) int {
	return query[int](e, `select count(*) from memberships where project_id=$1 and role='admin'`, pid)
}

func TestLastAdminCannotLeaveDemoteOrBeRemoved(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Admin duy nhất")
	pid := e.newProject(admin, "Một admin")
	other := e.newUser("Thành viên")
	e.addMember(pid, other, "member")
	url := "/api/projects/" + pid.String() + "/members/"

	if r := e.do(http.MethodDelete, url+admin.id.String(), admin, nil); r.status != 409 || r.code() != "LAST_ADMIN" {
		t.Errorf("admin cuối rời project: HTTP %d %s, muốn 409 LAST_ADMIN", r.status, r.body)
	}
	if r := e.do(http.MethodPatch, url+admin.id.String(), admin, map[string]string{"role": "member"}); r.status != 409 || r.code() != "LAST_ADMIN" {
		t.Errorf("admin cuối tự hạ quyền: HTTP %d %s, muốn 409 LAST_ADMIN", r.status, r.body)
	}
	e.must(e.do(http.MethodPatch, url+admin.id.String(), admin, map[string]string{"role": "admin"}), http.StatusOK)
	if n := e.adminCount(pid); n != 1 {
		t.Errorf("còn %d admin, muốn 1", n)
	}

	second := e.newUser("Admin thứ hai")
	e.addMember(pid, second, "admin")
	e.must(e.do(http.MethodDelete, url+second.id.String(), admin, nil), http.StatusNoContent)
	if r := e.do(http.MethodDelete, url+admin.id.String(), admin, nil); r.status != 409 || r.code() != "LAST_ADMIN" {
		t.Errorf("sau khi xoá admin thứ hai, admin còn lại rời project: HTTP %d %s", r.status, r.body)
	}
}

// race chạy hai request cùng lúc (cùng một điểm xuất phát) và trả về kết quả theo thứ tự.
func race(e *env, a, b func() resp) [2]resp {
	var out [2]resp
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i, fn := range []func() resp{a, b} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			out[i] = fn()
		}()
	}
	close(start)
	wg.Wait()
	return out
}

// Hai admin cùng rời / xoá / hạ quyền nhau, lặp 20 lần cho mỗi kiểu: luôn còn đúng một người thành công và ít nhất một admin.
func TestConcurrentLastAdminRace(t *testing.T) {
	e := newEnv(t)
	// Mỗi kiểu trả về hai thao tác: a tác động lên b và b tác động lên a (hoặc chính mình).
	ops := []struct {
		name string
		fn   func(pid uuid.UUID, a, b *user) (func() resp, func() resp)
	}{
		{"cùng rời project", func(pid uuid.UUID, a, b *user) (func() resp, func() resp) {
			return func() resp { return e.do(http.MethodDelete, selfPath(pid, a), a, nil) },
				func() resp { return e.do(http.MethodDelete, selfPath(pid, b), b, nil) }
		}},
		{"xoá lẫn nhau", func(pid uuid.UUID, a, b *user) (func() resp, func() resp) {
			return func() resp { return e.do(http.MethodDelete, selfPath(pid, b), a, nil) },
				func() resp { return e.do(http.MethodDelete, selfPath(pid, a), b, nil) }
		}},
		{"hạ quyền lẫn nhau", func(pid uuid.UUID, a, b *user) (func() resp, func() resp) {
			return func() resp { return e.do(http.MethodPatch, selfPath(pid, b), a, map[string]string{"role": "member"}) },
				func() resp { return e.do(http.MethodPatch, selfPath(pid, a), b, map[string]string{"role": "member"}) }
		}},
	}
	for _, o := range ops {
		for i := range 20 {
			a := e.newUser("A")
			b := e.newUser("B")
			pid := e.newProject(a, "Đua admin")
			e.addMember(pid, b, "admin")
			fa, fb := o.fn(pid, a, b)
			got := race(e, fa, fb)

			wins := 0
			for _, r := range got {
				switch {
				case r.status == 204 || r.status == 200:
					wins++
				case r.status == 409 && r.code() == "LAST_ADMIN", r.status == 403, r.status == 404:
				default:
					t.Errorf("%s lần %d: HTTP %d %s", o.name, i, r.status, r.body)
				}
			}
			if wins != 1 {
				t.Errorf("%s lần %d: %d thao tác thành công, muốn đúng 1 (%v)", o.name, i, wins, got)
			}
			if n := e.adminCount(pid); n < 1 {
				t.Fatalf("%s lần %d: project không còn admin nào", o.name, i)
			}
		}
	}
}

func selfPath(pid uuid.UUID, u *user) string {
	return "/api/projects/" + pid.String() + "/members/" + u.id.String()
}

func TestMemberLeavesButCommentsStay(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	e.must(e.do(http.MethodDelete, selfPath(f.pid, f.member), f.member, nil), http.StatusNoContent)

	if r := e.do(http.MethodGet, "/api/projects/"+f.pid.String(), f.member, nil); r.status != 404 {
		t.Errorf("người đã rời vẫn truy cập được project: HTTP %d", r.status)
	}
	if n := query[int](e, `select count(*) from comments where id=$1 and author_id=$2`, f.commentID, f.member.id); n != 1 {
		t.Errorf("comment của người đã rời bị mất")
	}
}

func TestAdminRemovesMemberImmediately(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	e.must(e.do(http.MethodDelete, selfPath(f.pid, f.target), f.admin, nil), http.StatusNoContent)
	if r := e.do(http.MethodGet, "/api/projects/"+f.pid.String()+"/documents", f.target, nil); r.status != 404 {
		t.Errorf("người bị xoá vẫn đọc được tài liệu: HTTP %d", r.status)
	}
	if r := e.do(http.MethodPatch, "/api/projects/"+f.pid.String()+"/members/"+f.member.id.String(), f.admin, map[string]string{"role": "bo-doi"}); r.status != 400 || r.code() != "INVALID_INPUT" {
		t.Errorf("vai trò sai: HTTP %d %s, muốn 400", r.status, r.body)
	}
	if r := e.do(http.MethodPatch, selfPath(f.pid, f.target), f.admin, map[string]string{"role": "member"}); r.status != 404 {
		t.Errorf("đổi vai trò người không còn là thành viên: HTTP %d, muốn 404", r.status)
	}
}

func TestPromoteAndDemoteMember(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	r := e.must(e.do(http.MethodPatch, selfPath(f.pid, f.member), f.admin, map[string]string{"role": "admin"}), http.StatusOK)
	if got := decode[struct {
		Role string `json:"role"`
	}](t, r).Role; got != "admin" {
		t.Errorf("sau khi thăng cấp: %q", got)
	}
	e.must(e.do(http.MethodPatch, selfPath(f.pid, f.member), f.admin, map[string]string{"role": "member"}), http.StatusOK)
	if n := e.adminCount(f.pid); n != 1 {
		t.Errorf("số admin sau khi thăng rồi hạ: %d, muốn 1", n)
	}
}

func TestNotificationPreference(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	url := "/api/projects/" + f.pid.String() + "/notifications"
	e.must(e.do(http.MethodPatch, url, f.member, map[string]bool{"emailEnabled": false}), http.StatusNoContent)
	if on := query[bool](e, `select email_enabled from memberships where project_id=$1 and user_id=$2`, f.pid, f.member.id); on {
		t.Errorf("email vẫn bật sau khi tắt")
	}
	if on := query[bool](e, `select email_enabled from memberships where project_id=$1 and user_id=$2`, f.pid, f.target.id); !on {
		t.Errorf("tắt email của người này làm ảnh hưởng người khác")
	}
	if r := e.do(http.MethodPatch, url, f.member, map[string]any{}); r.status != 400 || r.code() != "INVALID_INPUT" {
		t.Errorf("thiếu emailEnabled: HTTP %d %s, muốn 400", r.status, r.body)
	}
}

func TestChangeRoleOfUnknownUserIsNotFound(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	r := e.do(http.MethodPatch, selfPath(f.pid, &user{id: uuid.New()}), f.admin, map[string]string{"role": "member"})
	if r.status != 404 {
		t.Errorf("HTTP %d %s, muốn 404", r.status, r.body)
	}
}
