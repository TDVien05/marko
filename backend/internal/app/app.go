// Package app nối các feature thành một http.Handler; dùng cho main và test.
package app

import (
	"context"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"marko/internal/features/auth"
	"marko/internal/features/comment"
	"marko/internal/features/document"
	"marko/internal/features/document/render"
	"marko/internal/features/document/viewer"
	"marko/internal/features/invitation"
	"marko/internal/features/member"
	"marko/internal/features/notification"
	"marko/internal/features/project"
	"marko/internal/platform/bg"
	"marko/internal/platform/config"
	"marko/internal/platform/httpx"
	"marko/internal/platform/mail"
	"marko/internal/platform/ratelimit"
)

type App struct {
	Handler  http.Handler
	bg       *bg.Runner
	stop     context.CancelFunc
	notifier *notification.Service
}

// New dựng toàn bộ ứng dụng. Gọi Close khi tắt để chờ email nền và dừng các vòng dọn dẹp.
func New(cfg config.Config, pool *pgxpool.Pool, mailer mail.Mailer) (*App, error) {
	renderer, err := render.New(viewer.Script, render.ThemeCSS, cfg.AppOrigin)
	if err != nil {
		return nil, err
	}
	ctx, stop := context.WithCancel(context.Background())
	runner := &bg.Runner{}
	limiter := ratelimit.New()
	go limiter.Run(ctx)

	members := member.NewService(pool)
	projects := project.NewService(pool, members)
	notifier := notification.NewService(pool, cfg, mailer)
	docs := document.NewService(pool, members, projects, notifier, renderer, limiter, cfg, mailer)
	invites := invitation.NewService(pool, members, cfg, mailer, limiter)
	authSvc := auth.NewService(pool, cfg, mailer, runner, limiter, members, projects, invites, docs)
	go authSvc.RunCleanup(ctx)
	if cfg.NotifyDelay > 0 {
		go notifier.Run(ctx)
	}

	authCtl := auth.NewController(authSvc)
	required, optional := httpx.Middleware(authCtl.Require), httpx.Middleware(authCtl.Optional)

	mux := http.NewServeMux()
	authCtl.Register(mux)
	member.NewController(members).Register(mux, required)
	project.NewController(projects).Register(mux, required)
	invitation.NewController(invites).Register(mux, required, optional)
	document.NewController(docs).Register(mux, required, optional)
	comment.NewController(comment.NewService(pool, docs, projects, notifier, limiter)).Register(mux, required)
	notification.NewController(notifier).Register(mux, required)

	mux.Handle("GET /api/health", httpx.HandlerFunc(func(w http.ResponseWriter, r *http.Request) error {
		httpx.JSON(w, 200, map[string]bool{"ok": true})
		return nil
	}))
	mux.Handle("/api/", httpx.HandlerFunc(func(http.ResponseWriter, *http.Request) error { return httpx.NotFound() }))
	if cfg.StaticDir != "" {
		mux.Handle("/", httpx.SPA(cfg.StaticDir))
	}

	h := httpx.Chain(mux, httpx.Log, httpx.Recover, httpx.SecurityHeaders, httpx.OriginCheck(cfg.AppOrigin))
	return &App{Handler: h, bg: runner, stop: stop, notifier: notifier}, nil
}

// Close dừng vòng nền rồi chờ các email đang gửi (tối đa đến khi ctx hết hạn). Email thông báo chưa gửi ở lại database.
func (a *App) Close(ctx context.Context) error {
	a.stop()
	a.bg.Go("notify-close", 25*time.Second, a.notifier.Close)
	return a.bg.Close(ctx)
}

// ServerTimeouts áp dụng cho http.Server của main.
const (
	ReadHeaderTimeout = 10 * time.Second
	ReadTimeout       = 30 * time.Second
	WriteTimeout      = 60 * time.Second
	IdleTimeout       = 120 * time.Second
)
