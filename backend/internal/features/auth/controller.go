package auth

import (
	"log/slog"
	"net/http"
	"net/url"

	"github.com/google/uuid"

	"marko/internal/platform/httpx"
)

const (
	sessionCookie = "marko_session"
	oauthCookie   = "marko_oauth"
)

type Controller struct{ svc *Service }

func NewController(svc *Service) *Controller { return &Controller{svc} }

func (c *Controller) Register(mux *http.ServeMux) {
	mux.Handle("GET /api/auth/config", httpx.HandlerFunc(c.config))
	mux.Handle("GET /api/auth/me", c.Require(httpx.HandlerFunc(c.me)))
	mux.Handle("PATCH /api/auth/me", c.Require(httpx.HandlerFunc(c.rename)))
	mux.Handle("DELETE /api/auth/me", c.Require(httpx.HandlerFunc(c.deleteMe)))
	mux.Handle("GET /api/auth/me/deletion", c.Require(httpx.HandlerFunc(c.deletion)))
	mux.Handle("POST /api/auth/magic-link", httpx.HandlerFunc(c.magicLink))
	mux.Handle("POST /api/auth/verify", httpx.HandlerFunc(c.verify))
	mux.Handle("POST /api/auth/logout", httpx.HandlerFunc(c.logout))
	mux.Handle("GET /api/auth/google", httpx.HandlerFunc(c.googleStart))
	mux.Handle("GET /api/auth/google/callback", httpx.HandlerFunc(c.googleCallback))
}

func (c *Controller) setSession(w http.ResponseWriter, raw string) {
	http.SetCookie(w, &http.Cookie{
		Name: sessionCookie, Value: raw, Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode,
		Secure: c.svc.cfg.SecureCookies(), MaxAge: int(sessionTTL.Seconds()),
	})
}

func (c *Controller) clearCookie(w http.ResponseWriter, name, path string) {
	http.SetCookie(w, &http.Cookie{
		Name: name, Value: "", Path: path, HttpOnly: true, SameSite: http.SameSiteLaxMode,
		Secure: c.svc.cfg.SecureCookies(), MaxAge: -1,
	})
}

func (c *Controller) principal(w http.ResponseWriter, r *http.Request) (*http.Request, bool, error) {
	ck, err := r.Cookie(sessionCookie)
	if err != nil {
		return r, false, nil
	}
	u, refreshed, err := c.svc.Authenticate(r.Context(), ck.Value)
	if err != nil {
		return r, false, err
	}
	if u == nil {
		return r, false, nil
	}
	if refreshed {
		c.setSession(w, ck.Value)
	}
	ctx := httpx.WithPrincipal(r.Context(), httpx.Principal{ID: u.ID, Email: u.Email, Name: u.Name, AvatarURL: u.AvatarURL})
	return r.WithContext(ctx), true, nil
}

// Require chặn request chưa đăng nhập (401).
func (c *Controller) Require(next http.Handler) http.Handler {
	return httpx.HandlerFunc(func(w http.ResponseWriter, r *http.Request) error {
		r, ok, err := c.principal(w, r)
		if err != nil {
			return err
		}
		if !ok {
			return httpx.Unauthenticated()
		}
		next.ServeHTTP(w, r)
		return nil
	})
}

// Optional gắn người dùng nếu đã đăng nhập, không thì cho qua.
func (c *Controller) Optional(next http.Handler) http.Handler {
	return httpx.HandlerFunc(func(w http.ResponseWriter, r *http.Request) error {
		r, _, err := c.principal(w, r)
		if err != nil {
			return err
		}
		next.ServeHTTP(w, r)
		return nil
	})
}

func (c *Controller) config(w http.ResponseWriter, r *http.Request) error {
	httpx.JSON(w, 200, map[string]bool{"google": c.svc.cfg.GoogleEnabled()})
	return nil
}

func (c *Controller) me(w http.ResponseWriter, r *http.Request) error {
	p := httpx.Actor(r)
	httpx.JSON(w, 200, User{ID: p.ID, Email: p.Email, Name: p.Name, AvatarURL: p.AvatarURL})
	return nil
}

func (c *Controller) rename(w http.ResponseWriter, r *http.Request) error {
	var body struct {
		Name string `json:"name"`
	}
	if err := httpx.Decode(w, r, &body); err != nil {
		return err
	}
	u, err := c.svc.UpdateName(r.Context(), httpx.Actor(r).ID, body.Name)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, u)
	return nil
}

func (c *Controller) deletion(w http.ResponseWriter, r *http.Request) error {
	out, err := c.svc.Deletion(r.Context(), httpx.Actor(r).ID)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, out)
	return nil
}

func (c *Controller) deleteMe(w http.ResponseWriter, r *http.Request) error {
	var body struct {
		ConfirmEmail string      `json:"confirmEmail"`
		DeletingIDs  []uuid.UUID `json:"deletingIds"`
	}
	if err := httpx.Decode(w, r, &body); err != nil {
		return err
	}
	if err := c.svc.DeleteAccount(r.Context(), httpx.Actor(r), body.ConfirmEmail, body.DeletingIDs); err != nil {
		return err
	}
	c.clearCookie(w, sessionCookie, "/")
	httpx.NoContent(w)
	return nil
}

func (c *Controller) magicLink(w http.ResponseWriter, r *http.Request) error {
	var body struct {
		Email string `json:"email"`
		Next  string `json:"next"`
	}
	if err := httpx.Decode(w, r, &body); err != nil {
		return err
	}
	if err := c.svc.RequestLink(r.Context(), body.Email, body.Next, httpx.ClientIP(r, c.svc.cfg.TrustProxy), httpx.VercelClientIP(r, c.svc.cfg.TrustProxy)); err != nil {
		return err
	}
	httpx.NoContent(w)
	return nil
}

func (c *Controller) verify(w http.ResponseWriter, r *http.Request) error {
	var body struct {
		Token string `json:"token"`
		Name  string `json:"name"`
	}
	if err := httpx.Decode(w, r, &body); err != nil {
		return err
	}
	u, next, session, err := c.svc.Verify(r.Context(), body.Token, body.Name)
	if err != nil {
		return err
	}
	c.setSession(w, session)
	httpx.JSON(w, 200, map[string]any{"user": u, "next": next})
	return nil
}

func (c *Controller) logout(w http.ResponseWriter, r *http.Request) error {
	if ck, err := r.Cookie(sessionCookie); err == nil {
		if err := c.svc.Logout(r.Context(), ck.Value); err != nil {
			return err
		}
	}
	c.clearCookie(w, sessionCookie, "/")
	httpx.NoContent(w)
	return nil
}

// googleFailURL là trang đăng nhập báo lỗi, giữ next (vd. đường dẫn lời mời) nếu hợp lệ.
func (c *Controller) googleFailURL(next string) string {
	u := c.svc.cfg.AppOrigin + "/login?error=google"
	if n := SafeNext(next); n != "/" {
		u += "&next=" + url.QueryEscape(n)
	}
	return u
}

func (c *Controller) googleStart(w http.ResponseWriter, r *http.Request) error {
	if !c.svc.cfg.GoogleEnabled() {
		return httpx.NotFound()
	}
	next := r.URL.Query().Get("next")
	authURL, cookie, err := c.svc.GoogleStart(r.Context(), next)
	if err != nil {
		slog.Error("khởi tạo đăng nhập Google lỗi", "err", err.Error())
		http.Redirect(w, r, c.googleFailURL(next), http.StatusFound)
		return nil
	}
	http.SetCookie(w, &http.Cookie{
		Name: oauthCookie, Value: cookie, Path: "/api/auth/google", HttpOnly: true,
		SameSite: http.SameSiteLaxMode, Secure: c.svc.cfg.SecureCookies(), MaxAge: 600,
	})
	http.Redirect(w, r, authURL, http.StatusFound)
	return nil
}

func (c *Controller) googleCallback(w http.ResponseWriter, r *http.Request) error {
	if !c.svc.cfg.GoogleEnabled() {
		return httpx.NotFound()
	}
	next := ""
	fail := func(err error) error {
		slog.Warn("đăng nhập Google thất bại", "err", err.Error())
		c.clearCookie(w, oauthCookie, "/api/auth/google")
		http.Redirect(w, r, c.googleFailURL(next), http.StatusFound)
		return nil
	}
	ck, err := r.Cookie(oauthCookie)
	if err != nil {
		return fail(err)
	}
	if vals, perr := url.ParseQuery(ck.Value); perr == nil {
		next = vals.Get("next")
	}
	q := r.URL.Query()
	session, dest, err := c.svc.GoogleCallback(r.Context(), q.Get("code"), q.Get("state"), ck.Value)
	if err != nil {
		return fail(err)
	}
	c.clearCookie(w, oauthCookie, "/api/auth/google")
	c.setSession(w, session)
	http.Redirect(w, r, c.svc.cfg.AppOrigin+dest, http.StatusFound)
	return nil
}
