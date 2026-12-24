package app_test

import (
	"fmt"
	"net/http"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"

	"marko/internal/platform/config"
	"marko/internal/platform/token"
)

// verify gọi /api/auth/verify với khách (không cookie).
func (e *env) verify(tok, name string) resp {
	body := map[string]string{"token": tok}
	if name != "" {
		body["name"] = name
	}
	return e.do(http.MethodPost, "/api/auth/verify", nil, body)
}

func (e *env) me(u *user) resp { return e.do(http.MethodGet, "/api/auth/me", u, nil) }

func TestMagicLinkResponseIsUniform(t *testing.T) {
	e := newEnv(t)
	existing := e.newUser("Đã có tài khoản")
	for _, email := range []string{existing.email, randEmail()} {
		r := e.do(http.MethodPost, "/api/auth/magic-link", nil, map[string]string{"email": email})
		if r.status != http.StatusNoContent || len(r.body) != 0 {
			t.Errorf("magic-link tới %s: HTTP %d %s, muốn 204 rỗng", email, r.status, r.body)
		}
	}
	if r := e.do(http.MethodPost, "/api/auth/magic-link", nil, map[string]string{"email": "khong-phai-email"}); r.status != 400 || r.code() != "INVALID_INPUT" {
		t.Errorf("email sai định dạng: HTTP %d %s, muốn 400 INVALID_INPUT", r.status, r.body)
	}
}

// NAME_REQUIRED không được tiêu thụ token: nhập tên ở lần sau vẫn dùng được, rồi token mới hết hạn.
func TestNameRequiredDoesNotConsumeToken(t *testing.T) {
	e := newEnv(t)
	email := randEmail()
	tok := e.requestLink(email, "/")

	r := e.verify(tok, "")
	if r.status != 409 || r.code() != "NAME_REQUIRED" {
		t.Fatalf("thiếu tên: HTTP %d %s, muốn 409 NAME_REQUIRED", r.status, r.body)
	}
	if n := query[int](e, `select count(*) from users where email=$1`, email); n != 0 {
		t.Fatalf("NAME_REQUIRED không được tạo tài khoản, nhưng có %d", n)
	}

	r = e.must(e.verify(tok, "Ana Nguyễn"), http.StatusOK)
	user := decode[struct {
		User struct {
			Email string `json:"email"`
		} `json:"user"`
		Next string `json:"next"`
	}](e.t, r)
	if user.User.Email != email || user.Next != "/" {
		t.Errorf("verify trả về email %q next %q", user.User.Email, user.Next)
	}
	if c := r.cookie("marko_session"); c == nil || !c.HttpOnly || c.SameSite != http.SameSiteLaxMode || c.Value == "" {
		t.Errorf("cookie phiên thiếu HttpOnly hoặc SameSite=Lax: %+v", c)
	}

	if r := e.verify(tok, "Ana Nguyễn"); r.status != 410 || r.code() != "LOGIN_LINK_GONE" {
		t.Errorf("dùng lại token: HTTP %d %s, muốn 410 LOGIN_LINK_GONE", r.status, r.body)
	}
}

func TestLoginTokenIsSingleUseUnderConcurrency(t *testing.T) {
	e := newEnv(t)
	u := e.newUser("Đồng thời")
	tok := e.requestLink(u.email, "/")

	const n = 10
	results := make([]resp, n)
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			results[i] = e.serve(newRequest(http.MethodPost, "/api/auth/verify", map[string]string{"token": tok}), nil)
		}()
	}
	close(start)
	wg.Wait()

	success := 0
	for _, r := range results {
		switch r.status {
		case http.StatusOK:
			success++
		case http.StatusGone:
			if r.code() != "LOGIN_LINK_GONE" {
				t.Errorf("mã lỗi %q, muốn LOGIN_LINK_GONE", r.code())
			}
		default:
			t.Errorf("HTTP %d %s, muốn 200 hoặc 410", r.status, r.body)
		}
	}
	if success != 1 {
		t.Fatalf("%d request thành công, muốn đúng 1", success)
	}
}

func TestLoginLinkExpiresAfterFifteenMinutes(t *testing.T) {
	e := newEnv(t)
	email := randEmail()
	tok := e.requestLink(email, "/")
	ttl := query[float64](e, `select extract(epoch from expires_at - created_at) from login_tokens where token_hash=$1`, token.Hash(tok))
	if ttl < 899 || ttl > 901 { // created_at là now() của database, lệch vài micro giây so với Go
		t.Errorf("thời hạn link %v giây, muốn 900", ttl)
	}
	e.exec(`update login_tokens set expires_at = now() - interval '1 second' where token_hash=$1`, token.Hash(tok))
	if r := e.verify(tok, "Hết hạn"); r.status != 410 || r.code() != "LOGIN_LINK_GONE" {
		t.Fatalf("link hết hạn: HTTP %d %s, muốn 410 LOGIN_LINK_GONE", r.status, r.body)
	}
}

// Hai cách viết khác nhau của cùng email phải vào cùng một tài khoản.
func TestEmailNormalisationMapsToOneAccount(t *testing.T) {
	e := newEnv(t)
	tok := e.requestLink("  Ana.Nguyen@Example.TEST ", "/")
	first := decode[struct {
		User struct {
			ID    uuid.UUID `json:"id"`
			Email string    `json:"email"`
		} `json:"user"`
	}](e.t, e.must(e.verify(tok, "Ana"), http.StatusOK))
	if first.User.Email != "ana.nguyen@example.test" {
		t.Fatalf("email chưa chuẩn hoá: %q", first.User.Email)
	}

	tok2 := e.requestLink("ana.nguyen@example.test", "/")
	second := decode[struct {
		User struct {
			ID uuid.UUID `json:"id"`
		} `json:"user"`
	}](e.t, e.must(e.verify(tok2, ""), http.StatusOK))
	if second.User.ID != first.User.ID {
		t.Fatalf("hai email chuẩn hoá khác nhau cho hai tài khoản")
	}
	if n := query[int](e, `select count(*) from users where email='ana.nguyen@example.test'`); n != 1 {
		t.Fatalf("có %d tài khoản, muốn 1", n)
	}
	if r := e.do(http.MethodPost, "/api/auth/magic-link", nil, map[string]string{"email": "a b@example.test"}); r.status != 400 {
		t.Errorf("email có khoảng trắng bên trong: HTTP %d, muốn 400", r.status)
	}
}

func TestNextIsSanitised(t *testing.T) {
	cases := map[string]string{
		"/tai-lieu?x=1":                 "/tai-lieu?x=1",
		"/p/tiếng-việt":                 "/p/tiếng-việt",
		"//evil.example/x":              "/",
		"/\\evil.example":               "/",
		"https://evil.example/":         "/",
		"javascript:alert(1)":           "/",
		"/a\nb":                         "/",
		"":                              "/",
		"/" + strings.Repeat("a", 2000): "/",
	}
	for next, want := range cases {
		e := newEnv(t)
		tok := e.requestLink(randEmail(), next)
		r := e.must(e.verify(tok, "Người dùng"), http.StatusOK)
		got := decode[struct {
			Next string `json:"next"`
		}](t, r).Next
		if got != want {
			t.Errorf("next %q -> %q, muốn %q", next, got, want)
		}
	}
}

func TestOriginIsRequiredForMutations(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Origin")
	for _, origin := range []string{"", "https://evil.example", appOrigin + "/"} {
		req := newRequest(http.MethodPatch, "/api/projects/"+pid.String(), map[string]string{"name": "Đổi"})
		if origin == "" {
			req.Header.Del("Origin")
		} else {
			req.Header.Set("Origin", origin)
		}
		if r := e.serve(req, admin); r.status != 403 || r.code() != "ORIGIN_MISMATCH" {
			t.Errorf("PATCH với Origin %q: HTTP %d %s, muốn 403 ORIGIN_MISMATCH", origin, r.status, r.body)
		}
	}
	req := newRequest(http.MethodPost, "/api/auth/magic-link", map[string]string{"email": randEmail()})
	req.Header.Del("Origin")
	if r := e.serve(req, nil); r.status != 403 || r.code() != "ORIGIN_MISMATCH" {
		t.Errorf("magic-link không có Origin: HTTP %d %s, muốn 403", r.status, r.body)
	}
	if r := e.serve(withOrigin(newRequest(http.MethodPost, "/api/auth/logout", nil), "https://evil.example"), admin); r.status != 403 {
		t.Errorf("logout với Origin sai: HTTP %d, muốn 403", r.status)
	}
	if got := query[string](e, `select name from projects where id=$1`, pid); got != "Origin" {
		t.Errorf("request bị chặn vẫn đổi tên project thành %q", got)
	}
}

func withOrigin(r *http.Request, origin string) *http.Request {
	r.Header.Set("Origin", origin)
	return r
}

func TestSessionExpiresAfterThirtyDaysIdle(t *testing.T) {
	e := newEnv(t)
	u := e.newUser("Phiên")
	setLastUsed := func(interval string) {
		e.exec(`update sessions set last_used_at = now() - interval '`+interval+`' where user_id=$1`, u.id)
	}

	setLastUsed("31 days")
	if r := e.me(u); r.status != 401 {
		t.Errorf("session 31 ngày không dùng: HTTP %d, muốn 401", r.status)
	}

	u2 := e.newUser("Phiên gia hạn")
	e.exec(`update sessions set last_used_at = now() - interval '2 hours' where user_id=$1`, u2.id)
	r := e.must(e.me(u2), http.StatusOK)
	if c := r.cookie("marko_session"); c == nil || c.Value != u2.cookie {
		t.Errorf("session cũ hơn 1 giờ phải được gia hạn cookie, Set-Cookie: %v", r.header.Values("Set-Cookie"))
	}
	if age := query[float64](e, `select extract(epoch from now() - last_used_at) from sessions where user_id=$1`, u2.id); age > 60 {
		t.Errorf("last_used_at chưa được làm mới (cũ %v giây)", age)
	}

	u3 := e.newUser("Phiên mới")
	if r := e.must(e.me(u3), http.StatusOK); r.cookie("marko_session") != nil {
		t.Errorf("session vừa dùng không được gia hạn cookie")
	}
}

func TestLogoutEndsSession(t *testing.T) {
	e := newEnv(t)
	u := e.newUser("Đăng xuất")
	e.must(e.me(u), http.StatusOK)
	r := e.do(http.MethodPost, "/api/auth/logout", u, nil)
	if r.status != http.StatusNoContent {
		t.Fatalf("logout: HTTP %d, muốn 204", r.status)
	}
	if c := r.cookie("marko_session"); c == nil || c.MaxAge >= 0 || c.Value != "" {
		t.Errorf("logout phải xoá cookie, nhận %+v", c)
	}
	if r := e.me(u); r.status != 401 {
		t.Errorf("session cũ sau logout: HTTP %d, muốn 401", r.status)
	}
	if n := query[int](e, `select count(*) from sessions where user_id=$1`, u.id); n != 0 {
		t.Errorf("session còn %d dòng sau logout", n)
	}
}

func TestMeAndGarbageCookieAreUnauthenticated(t *testing.T) {
	e := newEnv(t)
	if r := e.me(nil); r.status != 401 || r.code() != "UNAUTHENTICATED" {
		t.Errorf("khách: HTTP %d %s", r.status, r.body)
	}
	fake := &user{cookie: "khong-phai-session"}
	if r := e.me(fake); r.status != 401 {
		t.Errorf("cookie rác: HTTP %d, muốn 401", r.status)
	}
}

func TestLoginRateLimitPerEmail(t *testing.T) {
	e := newEnv(t)
	email := randEmail()
	for range 5 {
		e.must(e.do(http.MethodPost, "/api/auth/magic-link", nil, map[string]string{"email": email}), http.StatusNoContent)
	}
	if r := e.do(http.MethodPost, "/api/auth/magic-link", nil, map[string]string{"email": email}); r.status != 429 || r.code() != "RATE_LIMITED" {
		t.Errorf("lần thứ 6 cho một email: HTTP %d %s, muốn 429 RATE_LIMITED", r.status, r.body)
	}
}

func TestLoginRateLimitPerIP(t *testing.T) {
	e := newEnv(t)
	for range 30 {
		e.must(e.do(http.MethodPost, "/api/auth/magic-link", nil, map[string]string{"email": randEmail()}), http.StatusNoContent)
	}
	if r := e.do(http.MethodPost, "/api/auth/magic-link", nil, map[string]string{"email": randEmail()}); r.status != 429 {
		t.Errorf("lần thứ 31 từ cùng IP: HTTP %d, muốn 429", r.status)
	}
}

func TestGoogleDisabledWithoutCredentials(t *testing.T) {
	e := newEnv(t)
	if r := e.do(http.MethodGet, "/api/auth/config", nil, nil); r.status != 200 || !strings.Contains(string(r.body), `"google":false`) {
		t.Errorf("config: HTTP %d %s", r.status, r.body)
	}
	if r := e.do(http.MethodGet, "/api/auth/google", nil, nil); r.status != 404 {
		t.Errorf("google khi chưa cấu hình: HTTP %d, muốn 404", r.status)
	}
}

// magicFrom xin link từ kết nối connIP (IP Railway ghi vào X-Real-IP); vercelIP là X-Vercel-Forwarded-For, "" để bỏ header.
func magicFrom(e *env, connIP, vercelIP, email string) resp {
	req := newRequest(http.MethodPost, "/api/auth/magic-link", map[string]string{"email": email})
	req.RemoteAddr = "10.0.0.1:4000"
	req.Header.Set("X-Real-IP", connIP)
	if vercelIP != "" {
		req.Header.Set("X-Vercel-Forwarded-For", vercelIP)
	}
	return e.serve(req, nil)
}

func trustProxyEnv(t *testing.T, trust bool) *env {
	return newEnvWithConfig(t, &fakeMailer{}, config.Config{AppOrigin: appOrigin, MailFrom: "Marko <no-reply@marko.local>", TrustProxy: trust})
}

// Cùng một kết nối (cùng proxy Vercel) nhưng khác IP người dùng: mỗi người có 30 lượt riêng.
func TestLoginLimitIsPerVercelClient(t *testing.T) {
	e := trustProxyEnv(t, true)
	const conn = "100.64.0.2"
	for range 30 {
		e.must(magicFrom(e, conn, "203.0.113.10", randEmail()), http.StatusNoContent)
	}
	if r := magicFrom(e, conn, "203.0.113.10", randEmail()); r.status != 429 {
		t.Errorf("client A lượt 31: HTTP %d, muốn 429", r.status)
	}
	if r := magicFrom(e, conn, "203.0.113.11", randEmail()); r.status != 204 {
		t.Errorf("client B cùng kết nối: HTTP %d, muốn 204", r.status)
	}
}

// Không có header Vercel, hoặc header rác: rơi về giới hạn 30 lượt theo kết nối.
func TestLoginLimitFallsBackWithoutVercelHeader(t *testing.T) {
	e := trustProxyEnv(t, true)
	const conn = "100.64.0.3"
	for range 30 {
		e.must(magicFrom(e, conn, "", randEmail()), http.StatusNoContent)
	}
	if r := magicFrom(e, conn, "", randEmail()); r.status != 429 {
		t.Errorf("không header, lượt 31: HTTP %d, muốn 429", r.status)
	}
	if r := magicFrom(e, conn, "rác", randEmail()); r.status != 429 {
		t.Errorf("header rác, lượt 32: HTTP %d, muốn 429", r.status)
	}
}

// Trần chung của một proxy là 600 lượt mỗi giờ, dù mỗi lượt đến từ IP người dùng khác nhau.
func TestLoginProxyCeiling(t *testing.T) {
	e := trustProxyEnv(t, true)
	const conn = "100.64.0.4"
	for i := range 600 {
		e.must(magicFrom(e, conn, fmt.Sprintf("198.18.%d.%d", i/256, i%256), randEmail()), http.StatusNoContent)
	}
	if r := magicFrom(e, conn, "198.19.0.1", randEmail()); r.status != 429 {
		t.Errorf("lượt 601 từ một proxy: HTTP %d, muốn 429", r.status)
	}
}

// Kẻ gọi thẳng backend giả header IP nạn nhân chỉ tự khoá được chính mình, không khoá được nạn nhân từ kết nối khác.
func TestForgedVercelHeaderCannotLockVictim(t *testing.T) {
	e := trustProxyEnv(t, true)
	const victim = "203.0.113.50"
	for range 30 {
		e.must(magicFrom(e, "100.64.0.9", victim, randEmail()), http.StatusNoContent)
	}
	if r := magicFrom(e, "100.64.0.9", victim, randEmail()); r.status != 429 {
		t.Errorf("kẻ giả mạo lượt 31: HTTP %d, muốn 429", r.status)
	}
	if r := magicFrom(e, "100.64.0.10", victim, randEmail()); r.status != 204 {
		t.Errorf("nạn nhân qua kết nối khác: HTTP %d, muốn 204", r.status)
	}
}

// Giới hạn theo email vẫn đúng khi IP người dùng đổi liên tục.
func TestLoginEmailLimitHoldsAcrossVercelIPs(t *testing.T) {
	e := trustProxyEnv(t, true)
	email := randEmail()
	for i := range 5 {
		e.must(magicFrom(e, "100.64.0.5", fmt.Sprintf("203.0.113.%d", 100+i), email), http.StatusNoContent)
	}
	if r := magicFrom(e, "100.64.0.5", "203.0.113.200", email); r.status != 429 {
		t.Errorf("email lượt 6 với IP mới: HTTP %d, muốn 429", r.status)
	}
}

// Không tin proxy thì header Vercel bị bỏ qua: đổi header không tạo thêm lượt.
func TestLoginIgnoresVercelHeaderWithoutTrustProxy(t *testing.T) {
	e := trustProxyEnv(t, false)
	for i := range 30 {
		e.must(magicFrom(e, "100.64.0.6", fmt.Sprintf("203.0.113.%d", i), randEmail()), http.StatusNoContent)
	}
	if r := magicFrom(e, "100.64.0.6", "203.0.113.250", randEmail()); r.status != 429 {
		t.Errorf("không tin proxy, lượt 31 với header mới: HTTP %d, muốn 429", r.status)
	}
}
