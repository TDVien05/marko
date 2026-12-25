package app_test

import (
	"net/http"
	"testing"

	"github.com/google/uuid"
)

// Từ chối lời mời (B44).

type sentInvite struct {
	ID       uuid.UUID `json:"id"`
	Declined bool      `json:"declined"`
}

func (e *env) sentInvites(admin *user, pid uuid.UUID) []sentInvite {
	e.t.Helper()
	return decode[[]sentInvite](e.t, e.must(e.do(http.MethodGet, "/api/projects/"+pid.String()+"/invitations", admin, nil), http.StatusOK))
}

func (e *env) decline(tok string, u *user) resp {
	return e.do(http.MethodPost, "/api/invitations/decline", u, map[string]string{"token": tok})
}

func (e *env) declineByID(id uuid.UUID, u *user) resp {
	return e.do(http.MethodPost, "/api/invitations/"+id.String()+"/decline", u, nil)
}

func TestDeclineInvitation(t *testing.T) {
	e := newEnv(t)
	admin, b, c := e.newUser("Admin"), e.newUser("Người nhận"), e.newUser("Người khác")
	p := e.newProject(admin, "Từ chối")
	id, tok := e.invite(admin, p, b.email)

	// Người khác, kể cả admin đã mời, không từ chối thay được.
	if r := e.decline(tok, admin); r.status != 403 || r.code() != "EMAIL_MISMATCH" {
		t.Errorf("admin từ chối thay: HTTP %d %s, muốn 403", r.status, r.body)
	}
	if r := e.declineByID(id, c); r.status != 404 {
		t.Errorf("người khác từ chối theo ID: HTTP %d, muốn 404", r.status)
	}
	if got := e.sentInvites(admin, p); len(got) != 1 || got[0].Declined {
		t.Fatalf("lời mời phải còn chờ: %+v", got)
	}

	for range 2 { // từ chối lần nữa vẫn thành công
		e.must(e.decline(tok, b), http.StatusNoContent)
	}
	if got := e.sentInvites(admin, p); len(got) != 1 || !got[0].Declined {
		t.Errorf("admin phải thấy đã từ chối: %+v", got)
	}
	if got := e.myInvites(b); len(got) != 0 {
		t.Errorf("đã từ chối mà còn trong danh sách của B: %s", names(got))
	}
	if r := e.accept(tok, b); r.status != 410 {
		t.Errorf("nhận sau khi từ chối: HTTP %d, muốn 410", r.status)
	}
	if r := e.acceptByID(id, b); r.status != 410 {
		t.Errorf("nhận theo ID sau khi từ chối: HTTP %d, muốn 410", r.status)
	}
	if r := e.preview(tok, b); r.status != 410 {
		t.Errorf("xem trước sau khi từ chối: HTTP %d, muốn 410", r.status)
	}

	// Gửi lại và mời lại đều mở lại lời mời.
	e.must(e.do(http.MethodPost, "/api/invitations/"+id.String()+"/resend", admin, nil), http.StatusOK)
	if got := e.sentInvites(admin, p); len(got) != 1 || got[0].Declined {
		t.Errorf("gửi lại phải xoá trạng thái từ chối: %+v", got)
	}
	e.must(e.declineByID(id, b), http.StatusNoContent)
	e.invite(admin, p, b.email)
	if got := e.sentInvites(admin, p); len(got) != 1 || got[0].Declined {
		t.Errorf("mời lại phải xoá trạng thái từ chối, không tạo dòng mới: %+v", got)
	}

	// Đã nhận hoặc hết hạn thì không từ chối được, membership còn nguyên.
	e.must(e.acceptByID(id, b), http.StatusOK)
	if r := e.declineByID(id, b); r.status != 410 {
		t.Errorf("từ chối sau khi nhận: HTTP %d, muốn 410", r.status)
	}
	e.must(e.do(http.MethodGet, "/api/projects/"+p.String(), b, nil), http.StatusOK)
	id2, tok2 := e.invite(admin, p, c.email)
	e.expireInvite(id2)
	if r := e.decline(tok2, c); r.status != 410 {
		t.Errorf("từ chối lời mời hết hạn: HTTP %d, muốn 410", r.status)
	}
}
