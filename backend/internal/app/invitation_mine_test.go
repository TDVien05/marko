package app_test

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/google/uuid"
)

// Lời mời trong app (B08): GET /api/invitations và nhận theo ID.

type myInvite struct {
	ID          uuid.UUID `json:"id"`
	ProjectName string    `json:"projectName"`
}

func (e *env) myInvites(u *user) []myInvite {
	e.t.Helper()
	return decode[[]myInvite](e.t, e.must(e.do(http.MethodGet, "/api/invitations", u, nil), http.StatusOK))
}

func (e *env) acceptByID(id uuid.UUID, u *user) resp {
	return e.do(http.MethodPost, "/api/invitations/"+id.String()+"/accept", u, nil)
}

func (e *env) expireInvite(id uuid.UUID) {
	e.exec(`update invitations set expires_at = now() - interval '1 hour' where id=$1`, id)
}

func names(list []myInvite) string {
	out := ""
	for _, i := range list {
		out += fmt.Sprintf("%q ", i.ProjectName)
	}
	return out
}

// Chỉ thấy lời mời còn hạn, chưa nhận, chưa bị thu hồi, gửi đúng email của mình.
func TestMyInvitationsShowOnlyLiveOwnInvites(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Admin")
	b := e.newUser("Người nhận")
	p1 := e.newProject(admin, "Còn hạn")
	p2 := e.newProject(admin, "Hết hạn")
	p3 := e.newProject(admin, "Bị thu hồi")
	p4 := e.newProject(admin, "Gửi người khác")

	id1, _ := e.invite(admin, p1, b.email)
	id2, _ := e.invite(admin, p2, b.email)
	e.expireInvite(id2)
	id3, _ := e.invite(admin, p3, b.email)
	e.must(e.do(http.MethodDelete, "/api/invitations/"+id3.String(), admin, nil), http.StatusNoContent)
	e.invite(admin, p4, randEmail())

	if got := e.myInvites(b); len(got) != 1 || got[0].ID != id1 || got[0].ProjectName != "Còn hạn" {
		t.Fatalf("lời mời của B: %s, muốn đúng một lời mời \"Còn hạn\"", names(got))
	}
	stranger := e.newUser("Người lạ")
	if got := e.myInvites(stranger); len(got) != 0 {
		t.Errorf("người lạ thấy lời mời: %s", names(got))
	}
}

// Nhận theo ID: người khác email thì 404; nhận hai lần đều 200; sau khi nhận thì không còn trong danh sách.
func TestAcceptByIDRules(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Admin")
	b := e.newUser("Người nhận")
	c := e.newUser("Người khác")
	p := e.newProject(admin, "Nhận theo ID")
	id, _ := e.invite(admin, p, b.email)

	if r := e.acceptByID(id, c); r.status != http.StatusNotFound || r.code() != "NOT_FOUND" {
		t.Errorf("người khác email nhận: HTTP %d %s, muốn 404", r.status, r.body)
	}
	for i := 0; i < 2; i++ {
		r := e.acceptByID(id, b)
		if r.status != http.StatusOK {
			t.Fatalf("nhận lần %d: HTTP %d %s, muốn 200", i+1, r.status, r.body)
		}
		if got := decode[struct {
			ProjectID uuid.UUID `json:"projectId"`
		}](t, r); got.ProjectID != p {
			t.Errorf("nhận lần %d trả về project %s, muốn %s", i+1, got.ProjectID, p)
		}
	}
	if got := e.myInvites(b); len(got) != 0 {
		t.Errorf("đã nhận nhưng vẫn còn trong danh sách: %s", names(got))
	}
	if n := query[int](e, `select count(*) from memberships where project_id=$1 and user_id=$2`, p, b.id); n != 1 {
		t.Errorf("số membership sau khi nhận hai lần: %d, muốn 1", n)
	}
}

// Lời mời đã hết hạn nhận theo ID: 410 INVITE_GONE.
func TestAcceptExpiredByIDIsGone(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Admin")
	b := e.newUser("Người nhận")
	p := e.newProject(admin, "Hết hạn")
	id, _ := e.invite(admin, p, b.email)
	e.expireInvite(id)
	if r := e.acceptByID(id, b); r.status != http.StatusGone || r.code() != "INVITE_GONE" {
		t.Errorf("nhận lời mời hết hạn: HTTP %d %s, muốn 410 INVITE_GONE", r.status, r.body)
	}
}

// Admin sẵn có nhận lời mời (vai trò member) vẫn giữ vai trò admin.
func TestExistingAdminKeepsRoleOnAccept(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Admin")
	c := e.newUser("Đồng admin")
	p := e.newProject(admin, "Giữ vai trò")
	e.addMember(p, c, "admin")
	e.exec(`insert into invitations (id, project_id, email, role, token_hash, invited_by, expires_at)
		values ($1,$2,$3,'member',$4,$5, now() + interval '1 day')`, uuid.New(), p, c.email, uuid.NewString(), admin.id)
	id := query[uuid.UUID](e, `select id from invitations where project_id=$1 and email=$2`, p, c.email)

	e.must(e.acceptByID(id, c), http.StatusOK)
	if role := query[string](e, `select role from memberships where project_id=$1 and user_id=$2`, p, c.id); role != "admin" {
		t.Errorf("vai trò sau khi nhận lời mời: %q, muốn admin", role)
	}
}
