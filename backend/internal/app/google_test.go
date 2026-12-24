package app_test

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coreos/go-oidc/v3/oidc/oidctest"
	"github.com/google/uuid"

	"marko/internal/platform/config"
	"marko/internal/platform/token"
)

// Các test Google thay http.DefaultTransport toàn cục nên phải chạy tuần tự: không dùng t.Parallel.

const (
	googleClientID     = "test-client-id.apps.googleusercontent.com"
	googleClientSecret = "test-client-secret"
	googleIssuer       = "https://accounts.google.com"
	googleAuthURL      = "https://accounts.google.com/auth"
	googleKeyID        = "test-key"
)

type googleGrant struct {
	challenge, redirectURI, idToken string
}

// fakeGoogle thay accounts.google.com: discovery và JWKS do oidctest phục vụ, /token do fakeGoogle kiểm tra.
type fakeGoogle struct {
	t   *testing.T
	key *rsa.PrivateKey
	idp *oidctest.Server

	mu            sync.Mutex
	grants        map[string]googleGrant // code -> thông tin lấy từ auth URL
	discoveries   int
	deadlines     int
	noDeadline    int
	discoveryFail bool          // discovery trả 500
	holdFirst     chan struct{} // nếu khác nil: discovery đầu tiên chờ kênh này đóng
	holding       chan struct{} // đóng khi discovery đầu tiên bắt đầu chờ
	failToken     bool          // /token trả 400
	noIDToken     bool          // /token không trả id_token
}

// newFakeGoogle cài fake làm http.DefaultTransport và trả lại transport cũ khi test kết thúc.
func newFakeGoogle(t *testing.T) *fakeGoogle {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	g := &fakeGoogle{t: t, key: key, grants: map[string]googleGrant{}}
	g.idp = &oidctest.Server{PublicKeys: []oidctest.PublicKey{{PublicKey: key.Public(), KeyID: googleKeyID, Algorithm: "RS256"}}}
	g.idp.SetIssuer(googleIssuer)
	prev := http.DefaultTransport
	http.DefaultTransport = g
	t.Cleanup(func() { http.DefaultTransport = prev })
	return g
}

// RoundTrip: mọi request ra ngoài phải có deadline và chỉ được tới accounts.google.com.
func (g *fakeGoogle) RoundTrip(req *http.Request) (*http.Response, error) {
	g.mu.Lock()
	if _, ok := req.Context().Deadline(); ok {
		g.deadlines++
	} else {
		g.noDeadline++
		g.t.Errorf("request tới %s không có context deadline", req.URL.Path)
	}
	g.mu.Unlock()
	if req.URL.Host != "accounts.google.com" {
		g.t.Errorf("request ra ngoài không mong đợi tới %s", req.URL.Host)
		return nil, errors.New("host không được phép trong test")
	}
	rec := httptest.NewRecorder()
	g.serveGoogle(rec, req)
	res := rec.Result()
	res.Request = req
	return res, nil
}

func (g *fakeGoogle) serveGoogle(w http.ResponseWriter, r *http.Request) {
	switch r.URL.Path {
	case "/.well-known/openid-configuration":
		g.mu.Lock()
		g.discoveries++
		n, fail, hold := g.discoveries, g.discoveryFail, g.holdFirst
		g.mu.Unlock()
		if fail {
			http.Error(w, "Google tạm thời không phản hồi", http.StatusInternalServerError)
			return
		}
		if hold != nil && n == 1 {
			close(g.holding)
			select {
			case <-hold:
			case <-r.Context().Done():
			}
		}
		g.idp.ServeHTTP(w, r)
	case "/keys":
		g.idp.ServeHTTP(w, r)
	case "/token":
		g.serveToken(w, r)
	default:
		g.t.Errorf("đường dẫn Google không mong đợi: %s", r.URL.Path)
		http.NotFound(w, r)
	}
}

// serveToken kiểm tra client credentials (Basic hoặc form), redirect_uri, code và PKCE rồi trả id_token.
func (g *fakeGoogle) serveToken(w http.ResponseWriter, r *http.Request) {
	if g.failToken {
		http.Error(w, `{"error":"invalid_grant"}`, http.StatusBadRequest)
		return
	}
	if err := r.ParseForm(); err != nil {
		http.Error(w, `{"error":"invalid_request"}`, http.StatusBadRequest)
		return
	}
	id, secret, ok := r.BasicAuth()
	if !ok {
		id, secret = r.PostForm.Get("client_id"), r.PostForm.Get("client_secret")
	}
	if id != googleClientID || secret != googleClientSecret {
		g.t.Errorf("token: client credentials sai")
		http.Error(w, `{"error":"invalid_client"}`, http.StatusUnauthorized)
		return
	}
	if r.PostForm.Get("grant_type") != "authorization_code" {
		g.t.Errorf("token: grant_type %q", r.PostForm.Get("grant_type"))
		http.Error(w, `{"error":"unsupported_grant_type"}`, http.StatusBadRequest)
		return
	}
	code := r.PostForm.Get("code")
	g.mu.Lock()
	gr, found := g.grants[code]
	delete(g.grants, code)
	g.mu.Unlock()
	if !found {
		g.t.Errorf("token: code không tồn tại hoặc đã dùng")
		http.Error(w, `{"error":"invalid_grant"}`, http.StatusBadRequest)
		return
	}
	if got := r.PostForm.Get("redirect_uri"); got != gr.redirectURI {
		g.t.Errorf("token: redirect_uri %q, muốn %q", got, gr.redirectURI)
		http.Error(w, `{"error":"invalid_grant"}`, http.StatusBadRequest)
		return
	}
	sum := sha256.Sum256([]byte(r.PostForm.Get("code_verifier")))
	if base64.RawURLEncoding.EncodeToString(sum[:]) != gr.challenge {
		g.t.Errorf("token: code_verifier không khớp code_challenge (PKCE)")
		http.Error(w, `{"error":"invalid_grant"}`, http.StatusBadRequest)
		return
	}
	res := map[string]any{"access_token": "ya29.test", "token_type": "Bearer", "expires_in": 3600}
	if !g.noIDToken {
		res["id_token"] = gr.idToken
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(res)
}

// approve đóng vai Google: nhận auth URL của app, người dùng duyệt, trả về code. claims ghi đè claim mặc định.
func (g *fakeGoogle) approve(authURL string, claims map[string]any) string {
	return g.approveSigned(authURL, claims, g.key)
}

func (g *fakeGoogle) approveSigned(authURL string, claims map[string]any, key *rsa.PrivateKey) string {
	g.t.Helper()
	u, err := url.Parse(authURL)
	if err != nil {
		g.t.Fatal(err)
	}
	q := u.Query()
	now := time.Now()
	c := map[string]any{
		"iss": googleIssuer, "aud": googleClientID, "sub": "1234567890",
		"iat": now.Unix(), "exp": now.Add(time.Hour).Unix(),
		"nonce": q.Get("nonce"), "email_verified": true,
	}
	for k, v := range claims {
		c[k] = v
	}
	payload, err := json.Marshal(c)
	if err != nil {
		g.t.Fatal(err)
	}
	idTok := oidctest.SignIDToken(key, googleKeyID, "RS256", string(payload))
	code, _ := token.New()
	g.mu.Lock()
	g.grants[code] = googleGrant{challenge: q.Get("code_challenge"), redirectURI: q.Get("redirect_uri"), idToken: idTok}
	g.mu.Unlock()
	return code
}

func otherKey(t *testing.T) *rsa.PrivateKey {
	t.Helper()
	k, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	return k
}

// googleEnv dựng app có Google (client giả) cùng fake Google.
func googleEnv(t *testing.T, origin string) (*env, *fakeGoogle) {
	t.Helper()
	g := newFakeGoogle(t)
	e := newEnvWithConfig(t, &fakeMailer{}, config.Config{
		AppOrigin: origin, MailFrom: "Marko <no-reply@marko.local>",
		GoogleClientID: googleClientID, GoogleClientSecret: googleClientSecret,
	})
	return e, g
}

// googleStart gọi /api/auth/google; next "" thì không gửi tham số.
func (e *env) googleStart(next string) resp {
	path := "/api/auth/google"
	if next != "" {
		path += "?next=" + url.QueryEscape(next)
	}
	return e.serve(newRequest(http.MethodGet, path, nil), nil)
}

// googleBack gọi callback với query thô và cookie oauth; oauth nil thì không gửi cookie.
func (e *env) googleBack(query string, oauth *http.Cookie) resp {
	req := newRequest(http.MethodGet, "/api/auth/google/callback?"+query, nil)
	if oauth != nil {
		req.AddCookie(oauth)
	}
	return e.serve(req, nil)
}

// googleLogin chạy cả luồng: start, Google duyệt với claims, callback.
func (e *env) googleLogin(g *fakeGoogle, next string, claims map[string]any) resp {
	e.t.Helper()
	start := e.must(e.googleStart(next), http.StatusFound)
	loc := start.header.Get("Location")
	code := g.approve(loc, claims)
	return e.googleBack("code="+url.QueryEscape(code)+"&state="+url.QueryEscape(authParams(e.t, loc).Get("state")), start.cookie("marko_oauth"))
}

func authParams(t *testing.T, loc string) url.Values {
	t.Helper()
	u, err := url.Parse(loc)
	if err != nil {
		t.Fatalf("Location %q không hợp lệ: %v", loc, err)
	}
	return u.Query()
}

func (e *env) sessionOf(r resp) *user {
	c := r.cookie("marko_session")
	if c == nil {
		return nil
	}
	return &user{cookie: c.Value}
}

type meBody struct {
	ID        uuid.UUID `json:"id"`
	Email     string    `json:"email"`
	Name      string    `json:"name"`
	AvatarURL *string   `json:"avatarUrl"`
}

func TestGoogleNewUserLogsIn(t *testing.T) {
	e, g := googleEnv(t, appOrigin)
	email := randEmail()
	const picture = "https://lh3.example.test/ana.png"

	start := e.must(e.googleStart("/tai-lieu?x=1"), http.StatusFound)
	loc := start.header.Get("Location")
	if !strings.HasPrefix(loc, googleAuthURL+"?") {
		t.Fatalf("Location %q không trỏ tới %s", loc, googleAuthURL)
	}
	p := authParams(t, loc)
	want := map[string]string{
		"client_id":             googleClientID,
		"redirect_uri":          appOrigin + "/api/auth/google/callback",
		"scope":                 "openid email profile",
		"code_challenge_method": "S256",
	}
	for k, v := range want {
		if got := p.Get(k); got != v {
			t.Errorf("auth URL %s = %q, muốn %q", k, got, v)
		}
	}
	for _, k := range []string{"state", "nonce", "code_challenge"} {
		if p.Get(k) == "" {
			t.Errorf("auth URL thiếu %s", k)
		}
	}

	code := g.approve(loc, map[string]any{"email": email, "name": "Ana Google", "picture": picture})
	cb := e.must(e.googleBack("code="+url.QueryEscape(code)+"&state="+url.QueryEscape(p.Get("state")), start.cookie("marko_oauth")), http.StatusFound)
	if got := cb.header.Get("Location"); got != appOrigin+"/tai-lieu?x=1" {
		t.Errorf("callback chuyển tới %q, muốn %q", got, appOrigin+"/tai-lieu?x=1")
	}
	if oc := cb.cookie("marko_oauth"); oc == nil || oc.MaxAge >= 0 {
		t.Errorf("cookie oauth không được xoá: %+v", oc)
	}
	sess := e.sessionOf(cb)
	if sess == nil {
		t.Fatalf("callback không đặt cookie session")
	}
	me := decode[meBody](t, e.must(e.me(sess), http.StatusOK))
	if me.Email != email || me.Name != "Ana Google" || me.AvatarURL == nil || *me.AvatarURL != picture {
		t.Errorf("/api/auth/me sau đăng nhập: %+v", me)
	}
}

func TestGoogleLinksExistingUserWithDifferentEmailCase(t *testing.T) {
	e, g := googleEnv(t, appOrigin)
	existing := e.newUserAt("Ana Nguyễn", randEmail())
	const picture = "https://lh3.example.test/new.png"

	start := e.must(e.googleStart(""), http.StatusFound)
	loc := start.header.Get("Location")
	code := g.approve(loc, map[string]any{"email": strings.ToUpper(existing.email), "name": "Ana Google", "picture": picture})
	cb := e.must(e.googleBack("code="+url.QueryEscape(code)+"&state="+url.QueryEscape(authParams(t, loc).Get("state")), start.cookie("marko_oauth")), http.StatusFound)

	me := decode[meBody](t, e.must(e.me(e.sessionOf(cb)), http.StatusOK))
	if me.ID != existing.id {
		t.Errorf("đăng nhập Google tạo user mới %v, muốn %v", me.ID, existing.id)
	}
	if me.Name != "Ana Nguyễn" {
		t.Errorf("tên bị đổi thành %q, muốn giữ %q", me.Name, "Ana Nguyễn")
	}
	if me.AvatarURL == nil || *me.AvatarURL != picture {
		t.Errorf("avatar chưa cập nhật: %v", me.AvatarURL)
	}
	if n := query[int](e, `select count(*) from users where email=$1`, existing.email); n != 1 {
		t.Errorf("có %d user cho email, muốn 1", n)
	}
}

// assertGoogleRejected kiểm tra đăng nhập bị từ chối: về /login?error=google, không có session, không tạo user.
func assertGoogleRejected(e *env, r resp, email string) {
	e.t.Helper()
	if want := appOrigin + "/login?error=google"; r.status != http.StatusFound || r.header.Get("Location") != want {
		e.t.Errorf("HTTP %d Location %q, muốn 302 tới %q", r.status, r.header.Get("Location"), want)
	}
	if r.cookie("marko_session") != nil {
		e.t.Errorf("đăng nhập bị từ chối nhưng vẫn đặt cookie session")
	}
	if n := query[int](e, `select count(*) from users where email=$1`, email); n != 0 {
		e.t.Errorf("đăng nhập bị từ chối nhưng tạo %d user", n)
	}
}

func TestGoogleRejectsBadCallbacks(t *testing.T) {
	type rejection struct {
		name     string
		claims   map[string]any
		signer   func(*testing.T) *rsa.PrivateKey // nil: ký bằng khoá của Google
		setup    func(*fakeGoogle)
		badState bool
		noCookie bool
	}
	cases := []rejection{
		{name: "thiếu cookie oauth", noCookie: true},
		{name: "state sai", badState: true},
		{name: "nonce sai", claims: map[string]any{"nonce": "khac"}},
		{name: "email chưa xác minh", claims: map[string]any{"email_verified": false}},
		{name: "aud sai", claims: map[string]any{"aud": "khac.apps.googleusercontent.com"}},
		{name: "iss sai", claims: map[string]any{"iss": "https://evil.example"}},
		{name: "id_token hết hạn", claims: map[string]any{"exp": time.Now().Add(-time.Hour).Unix()}},
		{name: "ký bằng key khác", signer: otherKey},
		{name: "thiếu id_token", setup: func(g *fakeGoogle) { g.noIDToken = true }},
		{name: "token endpoint 400", setup: func(g *fakeGoogle) { g.failToken = true }},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			e, g := googleEnv(t, appOrigin)
			email := randEmail()
			claims := map[string]any{"email": email, "name": "Người lạ"}
			for k, v := range c.claims {
				claims[k] = v
			}
			start := e.must(e.googleStart(""), http.StatusFound)
			loc := start.header.Get("Location")
			signer := g.key
			if c.signer != nil {
				signer = c.signer(t)
			}
			code := g.approveSigned(loc, claims, signer)
			if c.setup != nil {
				c.setup(g)
			}
			state := authParams(t, loc).Get("state")
			if c.badState {
				state = "khac"
			}
			var oc *http.Cookie
			if !c.noCookie {
				oc = start.cookie("marko_oauth")
			}
			r := e.googleBack("code="+url.QueryEscape(code)+"&state="+url.QueryEscape(state), oc)
			assertGoogleRejected(e, r, email)
		})
	}
}

func TestGoogleCancelKeepsNext(t *testing.T) {
	e, _ := googleEnv(t, appOrigin)
	start := e.must(e.googleStart("/invite/abc"), http.StatusFound)
	state := authParams(t, start.header.Get("Location")).Get("state")
	r := e.googleBack("error=access_denied&state="+url.QueryEscape(state), start.cookie("marko_oauth"))
	want := appOrigin + "/login?error=google&next=%2Finvite%2Fabc"
	if r.status != http.StatusFound || r.header.Get("Location") != want {
		t.Errorf("hủy đăng nhập: HTTP %d Location %q, muốn 302 tới %q", r.status, r.header.Get("Location"), want)
	}
}

func TestGoogleDiscoveryFailureKeepsNext(t *testing.T) {
	e, g := googleEnv(t, appOrigin)
	g.discoveryFail = true
	r := e.must(e.googleStart("/invite/abc"), http.StatusFound)
	want := appOrigin + "/login?error=google&next=%2Finvite%2Fabc"
	if got := r.header.Get("Location"); got != want {
		t.Errorf("discovery lỗi: Location %q, muốn %q", got, want)
	}
}

// Next không phải đường dẫn nội bộ bị bỏ, cả khi huỷ lẫn khi discovery lỗi.
func TestGoogleDropsHostileNext(t *testing.T) {
	want := appOrigin + "/login?error=google"
	for _, next := range []string{"//evil.com", "https://evil.com"} {
		t.Run("huỷ "+next, func(t *testing.T) {
			e, _ := googleEnv(t, appOrigin)
			start := e.must(e.googleStart(next), http.StatusFound)
			state := authParams(t, start.header.Get("Location")).Get("state")
			r := e.googleBack("error=access_denied&state="+url.QueryEscape(state), start.cookie("marko_oauth"))
			if got := r.header.Get("Location"); r.status != http.StatusFound || got != want {
				t.Errorf("HTTP %d Location %q, muốn %q", r.status, got, want)
			}
		})
		t.Run("discovery lỗi "+next, func(t *testing.T) {
			e, g := googleEnv(t, appOrigin)
			g.discoveryFail = true
			r := e.must(e.googleStart(next), http.StatusFound)
			if got := r.header.Get("Location"); got != want {
				t.Errorf("Location %q, muốn %q", got, want)
			}
		})
	}
}

func TestGoogleHTTPSOrigin(t *testing.T) {
	const origin = "https://marko.example.com"
	e, g := googleEnv(t, origin)
	start := e.must(e.googleStart("/tai-lieu"), http.StatusFound)
	loc := start.header.Get("Location")
	if got := authParams(t, loc).Get("redirect_uri"); got != origin+"/api/auth/google/callback" {
		t.Errorf("redirect_uri %q", got)
	}
	if sc := start.cookie("marko_oauth"); sc == nil || !sc.Secure {
		t.Errorf("cookie oauth thiếu Secure: %+v", sc)
	}

	code := g.approve(loc, map[string]any{"email": randEmail(), "name": "Người dùng https"})
	cb := e.must(e.googleBack("code="+url.QueryEscape(code)+"&state="+url.QueryEscape(authParams(t, loc).Get("state")), start.cookie("marko_oauth")), http.StatusFound)
	if got := cb.header.Get("Location"); got != origin+"/tai-lieu" {
		t.Errorf("callback chuyển tới %q, muốn %q", got, origin+"/tai-lieu")
	}
	if sess := cb.cookie("marko_session"); sess == nil || !sess.Secure {
		t.Errorf("cookie session thiếu Secure: %+v", sess)
	}
	if oc := cb.cookie("marko_oauth"); oc == nil || !oc.Secure || oc.MaxAge >= 0 {
		t.Errorf("cookie oauth xoá không đúng: %+v", oc)
	}
}

func TestGoogleInviteeCanAcceptAndOpenProject(t *testing.T) {
	e, g := googleEnv(t, appOrigin)
	f := e.newFixture()

	cb := e.googleLogin(g, "/invite/"+f.inviteToken, map[string]any{"email": f.inviteEmail, "name": "Được mời"})
	if got := cb.header.Get("Location"); cb.status != http.StatusFound || got != appOrigin+"/invite/"+f.inviteToken {
		t.Fatalf("callback: HTTP %d Location %q", cb.status, got)
	}
	// Người lạ thử trước: accept sai email không tiêu thụ lời mời.
	stranger := e.googleLogin(g, "", map[string]any{"email": randEmail(), "name": "Người lạ"})
	strangerSess := e.sessionOf(stranger)
	if strangerSess == nil {
		t.Fatalf("người lạ đăng nhập Google không có session")
	}
	if r := e.accept(f.inviteToken, strangerSess); r.status != http.StatusForbidden || r.code() != "EMAIL_MISMATCH" {
		t.Errorf("người lạ accept: HTTP %d %s, muốn 403 EMAIL_MISMATCH", r.status, r.body)
	}
	if r := e.do(http.MethodGet, "/api/projects/"+f.pid.String(), strangerSess, nil); r.status != http.StatusNotFound {
		t.Errorf("người lạ mở project: HTTP %d, muốn 404", r.status)
	}

	invitee := e.sessionOf(cb)
	if invitee == nil {
		t.Fatalf("callback không đặt cookie session")
	}
	pid := decode[struct {
		ProjectID uuid.UUID `json:"projectId"`
	}](t, e.must(e.accept(f.inviteToken, invitee), http.StatusOK)).ProjectID
	if pid != f.pid {
		t.Errorf("accept trả về projectId %v, muốn %v", pid, f.pid)
	}
	e.must(e.do(http.MethodGet, "/api/projects/"+f.pid.String(), invitee, nil), http.StatusOK)
}

func TestGoogleRequestsHaveDeadlines(t *testing.T) {
	e, g := googleEnv(t, appOrigin)
	cb := e.googleLogin(g, "", map[string]any{"email": randEmail(), "name": "Hạn"})
	if cb.status != http.StatusFound {
		t.Fatalf("đăng nhập: HTTP %d %s", cb.status, cb.body)
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	// discovery, JWKS và token: ít nhất ba request tới Google.
	if g.deadlines < 3 || g.noDeadline != 0 {
		t.Errorf("request tới Google có deadline %d, không có %d; muốn ít nhất 3 và 0", g.deadlines, g.noDeadline)
	}
}

// Lần start thứ hai không được bị chặn khi discovery đầu tiên còn đang chờ.
func TestGoogleSecondStartWhileDiscoveryBlocks(t *testing.T) {
	e, g := googleEnv(t, appOrigin)
	g.holdFirst = make(chan struct{})
	g.holding = make(chan struct{})

	first := make(chan resp, 1)
	go func() { first <- e.googleStart("") }()
	select {
	case <-g.holding:
	case <-time.After(5 * time.Second):
		close(g.holdFirst)
		<-first
		t.Fatal("discovery đầu tiên không tới Google")
	}

	second := make(chan resp, 1)
	go func() { second <- e.googleStart("") }()
	var r2 resp
	blocked := false
	select {
	case r2 = <-second:
	case <-time.After(5 * time.Second):
		blocked = true
	}
	close(g.holdFirst)
	r1 := <-first
	if blocked {
		<-second
		t.Fatal("lần start thứ hai bị chặn khi discovery đầu tiên chưa xong")
	}
	if r1.status != http.StatusFound || r2.status != http.StatusFound {
		t.Errorf("HTTP lần 1 %d, lần 2 %d; muốn cả hai 302", r1.status, r2.status)
	}
	if !strings.HasPrefix(r2.header.Get("Location"), googleAuthURL+"?") {
		t.Errorf("lần start thứ hai Location %q", r2.header.Get("Location"))
	}
}
