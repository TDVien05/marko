package main

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"marko/internal/app"
	"marko/internal/platform/config"
	"marko/internal/platform/db"
	"marko/internal/platform/mail"
)

func main() {
	slog.SetDefault(slog.New(slog.NewTextHandler(os.Stdout, nil)))
	if err := run(); err != nil {
		slog.Error("server dừng vì lỗi", "err", err.Error())
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	p, err := connect(ctx, cfg)
	if err != nil {
		return err
	}
	defer p.Close()

	var mailer mail.Mailer = &mail.SMTP{Host: cfg.SMTPHost, Port: cfg.SMTPPort, User: cfg.SMTPUser, Password: cfg.SMTPPassword, From: cfg.MailFrom}
	if cfg.ResendAPIKey != "" {
		mailer = &mail.Resend{APIKey: cfg.ResendAPIKey, From: cfg.MailFrom}
	}
	a, err := app.New(cfg, p, mailer)
	if err != nil {
		return err
	}
	srv := &http.Server{
		Addr:              net.JoinHostPort("", cfg.Port),
		Handler:           a.Handler,
		ReadHeaderTimeout: app.ReadHeaderTimeout,
		ReadTimeout:       app.ReadTimeout,
		WriteTimeout:      app.WriteTimeout,
		IdleTimeout:       app.IdleTimeout,
		MaxHeaderBytes:    32 << 10,
	}
	errc := make(chan error, 1)
	go func() { errc <- srv.ListenAndServe() }()
	slog.Info("marko đang chạy", "addr", srv.Addr)

	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
	}
	slog.Info("đang tắt server")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil && !errors.Is(err, http.ErrServerClosed) {
		slog.Error("shutdown http lỗi", "err", err.Error())
	}
	return a.Close(shutdownCtx) // chờ email thông báo đang gửi
}

func connect(ctx context.Context, cfg config.Config) (*pgxpool.Pool, error) {
	var p *pgxpool.Pool
	var err error
	for i := 0; i < 30; i++ { // chờ database sẵn sàng khi khởi động cùng lúc
		if p, err = db.Connect(ctx, cfg.DatabaseURL); err == nil {
			break
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(time.Second):
		}
	}
	if err != nil {
		return nil, err
	}
	if err := db.Migrate(ctx, p); err != nil {
		p.Close()
		return nil, err
	}
	return p, nil
}
