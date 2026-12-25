package app_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"marko/internal/features/invitation"
)

type previewBody struct {
	Status      string    `json:"status"`
	Email       string    `json:"email"`
	MaskedEmail string    `json:"maskedEmail"`
	ProjectName string    `json:"projectName"`
	InviterName *string   `json:"inviterName"`
	Role        string    `json:"role"`
	ProjectID   uuid.UUID `json:"projectId"`
}

func (e *env) preview(tok string, u *user) resp {
	return e.do(http.MethodPost, "/api/invitations/preview", u, map[string]string{"token": tok})
}

func (e *env) accept(tok string, u *user) resp {
	return e.do(http.MethodPost, "/api/invitations/accept", u, map[string]string{"token": tok})
}

func (e *env) invitationCount(pid uuid.UUID, email string, accepted bool) int {
	clause := "accepted_at is null"
	if accepted {
		clause = "accepted_at is not null"
	}
	return query[int](e, `select count(*) from invitations where project_id=$1 and email=$2 and `+clause, pid, email)
}

func TestInviteeOnlyEmailCanAccept(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	stranger := e.newUser("Người lạ")

	r := e.accept(f.inviteToken, stranger)
	if r.status != 403 || r.code() != "EMAIL_MISMATCH" || !strings.Contains(string(r.body), "***") {
		t.Fatalf("email khác nhận lời mời: HTTP %d %s, muốn 403 EMAIL_MISMATCH có email che", r.status, r.body)
	}
	if n := query[int](e, `select count(*) from memberships where project_id=$1 and user_id=$2`, f.pid, stranger.id); n != 0 {
		t.Errorf("người lạ có %d membership sau khi bị từ chối", n)
	}
	if e.invitationCount(f.pid, f.inviteEmail, false) != 1 {
		t.Errorf("lời mời đã bị tiêu thụ dù bị từ chối")
	}
	p := decode[previewBody](t, e.must(e.preview(f.inviteToken, stranger), 200))
	if p.Status != "wrong_email" || p.MaskedEmail != "u***@example.test" {
		t.Errorf("preview cho người lạ: %+v", p)
	}
}

func TestExpiredInvitation(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	invitee := e.newUserAt("Được mời", f.inviteEmail)
	e.exec(`update invitations set expires_at = now() - interval '1 minute' where id=$1`, f.invID)

	if r := e.accept(f.inviteToken, invitee); r.status != 410 || r.code() != "INVITE_GONE" {
		t.Errorf("accept lời mời hết hạn: HTTP %d %s, muốn 410 INVITE_GONE", r.status, r.body)
	}
	if r := e.preview(f.inviteToken, nil); r.status != 410 {
		t.Errorf("preview khách lời mời hết hạn: HTTP %d, muốn 410", r.status)
	}
	if r := e.preview(f.inviteToken, invitee); r.status != 410 {
		t.Errorf("preview người được mời, lời mời hết hạn: HTTP %d, muốn 410", r.status)
	}
	if n := query[int](e, `select count(*) from memberships where project_id=$1 and user_id=$2`, f.pid, invitee.id); n != 0 {
		t.Errorf("lời mời hết hạn vẫn tạo membership")
	}
	list := decode[[]struct {
		Expired bool `json:"expired"`
	}](t, e.must(e.do(http.MethodGet, "/api/projects/"+f.pid.String()+"/invitations", f.admin, nil), 200))
	if len(list) != 1 || !list[0].Expired {
		t.Errorf("danh sách lời mời không đánh dấu expired: %+v", list)
	}
}

func TestRevokedInvitation(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	invitee := e.newUserAt("Được mời", f.inviteEmail)
	e.must(e.do(http.MethodDelete, "/api/invitations/"+f.invID.String(), f.admin, nil), http.StatusNoContent)

	if r := e.accept(f.inviteToken, invitee); r.status != 410 || r.code() != "INVITE_GONE" {
		t.Errorf("accept lời mời đã thu hồi: HTTP %d %s, muốn 410 INVITE_GONE", r.status, r.body)
	}
	if r := e.preview(f.inviteToken, invitee); r.status != 410 {
		t.Errorf("preview lời mời đã thu hồi: HTTP %d, muốn 410", r.status)
	}
}

// Gửi lại làm token cũ mất hiệu lực và tính lại hạn 7 ngày.
func TestResendKillsOldToken(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	invitee := e.newUserAt("Được mời", f.inviteEmail)
	before := len(e.mail.to(f.inviteEmail))
	e.must(e.do(http.MethodPost, "/api/invitations/"+f.invID.String()+"/resend", f.admin, nil), http.StatusOK)
	newTok := tokenIn(e.t, e.waitMail(f.inviteEmail, before), inviteRe)
	if newTok == f.inviteToken {
		t.Fatalf("gửi lại không đổi token")
	}

	if r := e.accept(f.inviteToken, invitee); r.status != 410 || r.code() != "INVITE_GONE" {
		t.Errorf("token cũ sau khi gửi lại: HTTP %d %s, muốn 410", r.status, r.body)
	}
	if r := e.preview(f.inviteToken, nil); r.status != 410 {
		t.Errorf("preview token cũ: HTTP %d, muốn 410", r.status)
	}
	days := query[float64](e, `select extract(epoch from expires_at - now())/86400 from invitations where id=$1`, f.invID)
	if days < 6.9 || days > 7.01 {
		t.Errorf("hạn sau khi gửi lại còn %.2f ngày, muốn khoảng 7", days)
	}
	e.must(e.accept(newTok, invitee), http.StatusOK)
}

func TestReinviteLeavesOneRow(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	r := e.must(e.do(http.MethodPost, "/api/projects/"+f.pid.String()+"/invitations", f.admin,
		map[string]any{"emails": []string{f.inviteEmail}, "role": "member"}), http.StatusOK)
	results := decode[struct {
		Results []struct {
			Status string `json:"status"`
		} `json:"results"`
	}](t, r).Results
	if len(results) != 1 || results[0].Status != "sent" {
		t.Errorf("mời lại: %+v, muốn một kết quả sent", results)
	}
	if n := e.invitationCount(f.pid, f.inviteEmail, false); n != 1 {
		t.Errorf("mời lại tạo %d lời mời chờ, muốn 1", n)
	}
}

func TestDuplicateEmailsInOneRequestAreMerged(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Trùng email")
	addr := randEmail()
	r := e.must(e.do(http.MethodPost, "/api/projects/"+pid.String()+"/invitations", admin,
		map[string]any{"emails": []string{addr, strings.ToUpper(addr), "  " + addr + " "}, "role": "member"}), http.StatusOK)
	results := decode[struct {
		Results []struct {
			Email  string `json:"email"`
			Status string `json:"status"`
		} `json:"results"`
	}](t, r).Results
	if len(results) != 1 || results[0].Status != "sent" {
		t.Errorf("kết quả trùng email: %+v, muốn một kết quả sent", results)
	}
	if n := len(e.mail.to(addr)); n != 1 {
		t.Errorf("gửi %d email cho địa chỉ trùng, muốn 1", n)
	}
	if n := e.invitationCount(pid, addr, false); n != 1 {
		t.Errorf("%d lời mời cho địa chỉ trùng, muốn 1", n)
	}
}

func TestInviteReportsEachEmailStatus(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	fresh := randEmail()
	r := e.must(e.do(http.MethodPost, "/api/projects/"+f.pid.String()+"/invitations", f.admin,
		map[string]any{"emails": []string{"khong-hop-le", f.member.email, fresh}, "role": "member"}), http.StatusOK)
	got := map[string]string{}
	for _, res := range decode[struct {
		Results []struct {
			Email  string `json:"email"`
			Status string `json:"status"`
		} `json:"results"`
	}](t, r).Results {
		got[res.Email] = res.Status
	}
	want := map[string]string{"khong-hop-le": "invalid", f.member.email: "already_member", fresh: "sent"}
	for k, v := range want {
		if got[k] != v {
			t.Errorf("%s: %q, muốn %q (cả kết quả: %v)", k, got[k], v, got)
		}
	}
	if n := e.invitationCount(f.pid, f.member.email, false); n != 0 {
		t.Errorf("người đã là thành viên có %d lời mời chờ", n)
	}
}

func TestInviteValidation(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	url := "/api/projects/" + f.pid.String() + "/invitations"
	tooMany := make([]string, 21)
	for i := range tooMany {
		tooMany[i] = randEmail()
	}
	for name, body := range map[string]map[string]any{
		"không có email": {"emails": []string{}, "role": "member"},
		"21 email":       {"emails": tooMany, "role": "member"},
		"vai trò lạ":     {"emails": []string{randEmail()}, "role": "owner"},
	} {
		if r := e.do(http.MethodPost, url, f.admin, body); r.status != 400 || r.code() != "INVALID_INPUT" {
			t.Errorf("%s: HTTP %d %s, muốn 400 INVALID_INPUT", name, r.status, r.body)
		}
	}
	addr := randEmail()
	e.must(e.do(http.MethodPost, url, f.admin, map[string]any{"emails": []string{addr}}), http.StatusOK)
	if role := query[string](e, `select role from invitations where email=$1`, addr); role != "member" {
		t.Errorf("không chọn vai trò thì phải là member, nhận %q", role)
	}
}

// Gửi lỗi: báo send_failed, danh sách hiện sendFailed, và mời lại thành công thì cờ được xoá.
func TestSendFailureIsReported(t *testing.T) {
	m := &fakeMailer{}
	e := newEnvWithMailer(t, m)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Lỗi gửi")
	bad, good := randEmail(), randEmail()
	m.setFail(func(to string) bool { return to == bad })

	r := e.must(e.do(http.MethodPost, "/api/projects/"+pid.String()+"/invitations", admin,
		map[string]any{"emails": []string{bad, good}, "role": "member"}), http.StatusOK)
	statuses := map[string]string{}
	for _, res := range decode[struct {
		Results []struct {
			Email  string `json:"email"`
			Status string `json:"status"`
		} `json:"results"`
	}](t, r).Results {
		statuses[res.Email] = res.Status
	}
	if statuses[bad] != "send_failed" || statuses[good] != "sent" {
		t.Fatalf("trạng thái: %v", statuses)
	}
	flags := func() map[string]bool {
		out := map[string]bool{}
		for _, inv := range decode[[]struct {
			Email      string `json:"email"`
			SendFailed bool   `json:"sendFailed"`
		}](t, e.must(e.do(http.MethodGet, "/api/projects/"+pid.String()+"/invitations", admin, nil), 200)) {
			out[inv.Email] = inv.SendFailed
		}
		return out
	}
	if f := flags(); !f[bad] || f[good] {
		t.Fatalf("sendFailed trong danh sách: %v", f)
	}

	m.setFail(nil)
	e.must(e.do(http.MethodPost, "/api/projects/"+pid.String()+"/invitations", admin,
		map[string]any{"emails": []string{bad}, "role": "member"}), http.StatusOK)
	if f := flags(); f[bad] {
		t.Errorf("gửi lại thành công nhưng sendFailed vẫn true")
	}
}

func TestPreviewStates(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	invitee := e.newUserAt("Được mời", f.inviteEmail)

	if p := decode[previewBody](t, e.must(e.preview(f.inviteToken, nil), 200)); p.Status != "login_required" || p.Email != f.inviteEmail {
		t.Errorf("khách: %+v", p)
	}
	if p := decode[previewBody](t, e.must(e.preview(f.inviteToken, f.other), 200)); p.Status != "wrong_email" {
		t.Errorf("sai email: %+v", p)
	}
	p := decode[previewBody](t, e.must(e.preview(f.inviteToken, invitee), 200))
	if p.Status != "ready" || p.ProjectName != f.name || p.Role != "member" || p.InviterName == nil || *p.InviterName != "Quản trị" {
		t.Errorf("đúng email: %+v", p)
	}
	if p := decode[previewBody](t, e.must(e.preview(f.inviteToken, f.member), 200)); p.Status != "wrong_email" {
		t.Errorf("thành viên khác mở lời mời còn chờ (B44): %+v, muốn wrong_email", p)
	}
	if r := e.preview("khong-ton-tai", nil); r.status != 410 || r.code() != "INVITE_GONE" {
		t.Errorf("token lạ: HTTP %d %s, muốn 410", r.status, r.body)
	}

	e.must(e.accept(f.inviteToken, invitee), http.StatusOK)
	if p := decode[previewBody](t, e.must(e.preview(f.inviteToken, invitee), 200)); p.Status != "already_member" || p.ProjectID != f.pid {
		t.Errorf("token đã dùng, người đã vào: %+v", p)
	}
	if r := e.preview(f.inviteToken, nil); r.status != 410 {
		t.Errorf("token đã dùng, khách: HTTP %d, muốn 410", r.status)
	}
}

func TestAcceptIsIdempotentForMembers(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	invitee := e.newUserAt("Được mời", f.inviteEmail)
	r := e.must(e.accept(f.inviteToken, invitee), http.StatusOK)
	if got := decode[struct {
		ProjectID uuid.UUID `json:"projectId"`
	}](t, r).ProjectID; got != f.pid {
		t.Errorf("accept trả về projectId %v, muốn %v", got, f.pid)
	}
	if role := query[string](e, `select role from memberships where project_id=$1 and user_id=$2`, f.pid, invitee.id); role != "member" {
		t.Errorf("vai trò sau khi nhận lời mời: %q", role)
	}
	if n := query[int](e, `select count(*) from invitations where id=$1 and accepted_at is not null`, f.invID); n != 1 {
		t.Errorf("lời mời chưa được đánh dấu đã nhận")
	}
	e.must(e.accept(f.inviteToken, invitee), http.StatusOK)
}

// Người đã là thành viên nhận lời mời thì giữ vai trò hiện tại (admin không bị hạ xuống member).
func TestAcceptKeepsExistingRole(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	invitee := e.newUserAt("Đã là admin", f.inviteEmail)
	e.addMember(f.pid, invitee, "admin")
	e.must(e.accept(f.inviteToken, invitee), http.StatusOK)
	if role := query[string](e, `select role from memberships where project_id=$1 and user_id=$2`, f.pid, invitee.id); role != "admin" {
		t.Errorf("accept hạ vai trò admin xuống %q", role)
	}
}

// Một email treo tới hết ngân sách gửi: lời mời vẫn 200, email còn lại báo send_failed và không gửi nữa.
func TestInviteSendBudgetExceeded(t *testing.T) {
	old := invitation.SendBudget
	invitation.SendBudget = 500 * time.Millisecond
	t.Cleanup(func() { invitation.SendBudget = old })

	var hung string
	e := newEnvWithMailer(t, &fakeMailer{block: func(to string) bool { return to == hung }})
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Hết ngân sách")
	emails := []string{randEmail(), randEmail(), randEmail(), randEmail()}
	hung = emails[1]

	start := time.Now()
	r := e.must(e.do(http.MethodPost, "/api/projects/"+pid.String()+"/invitations", admin,
		map[string]any{"emails": emails, "role": "member"}), http.StatusOK)
	if d := time.Since(start); d > 5*time.Second {
		t.Errorf("mời mất %v, ngân sách là 500ms", d)
	}
	results := decode[struct {
		Results []struct {
			Email  string `json:"email"`
			Status string `json:"status"`
		} `json:"results"`
	}](t, r).Results
	want := []string{"sent", "send_failed", "send_failed", "send_failed"}
	if len(results) != len(want) {
		t.Fatalf("%d kết quả, muốn %d: %+v", len(results), len(want), results)
	}
	for i, res := range results {
		if res.Email != emails[i] || res.Status != want[i] {
			t.Errorf("kết quả %d: %s %q, muốn %s %q", i, res.Email, res.Status, emails[i], want[i])
		}
	}
	for i, addr := range emails {
		if n := query[int](e, `select count(*) from invitations where project_id=$1 and email=$2`, pid, addr); n != 1 {
			t.Errorf("email %d có %d lời mời, muốn 1", i, n)
		}
		if failed := query[bool](e, `select send_failed from invitations where project_id=$1 and email=$2`, pid, addr); failed != (want[i] == "send_failed") {
			t.Errorf("email %d: send_failed=%v, không khớp trạng thái %q", i, failed, want[i])
		}
	}
}

// Gửi lại lỗi phải hiện sendFailed=true; gửi lại thành công thì cờ về false.
func TestResendFailureIsReported(t *testing.T) {
	m := &fakeMailer{}
	e := newEnvWithMailer(t, m)
	f := e.newFixture()
	m.setFail(func(to string) bool { return to == f.inviteEmail })

	resend := func() bool {
		r := e.must(e.do(http.MethodPost, "/api/invitations/"+f.invID.String()+"/resend", f.admin, nil), http.StatusOK)
		return decode[struct {
			SendFailed bool `json:"sendFailed"`
		}](t, r).SendFailed
	}
	if !resend() {
		t.Errorf("gửi lại lỗi nhưng sendFailed=false")
	}
	m.setFail(nil)
	if resend() {
		t.Errorf("gửi lại thành công nhưng sendFailed=true")
	}
}
