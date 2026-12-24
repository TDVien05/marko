// Package config đọc cấu hình từ biến môi trường.
package config

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	DatabaseURL        string
	AppOrigin          string
	Port               string
	SMTPHost           string
	SMTPPort           int
	SMTPUser           string
	SMTPPassword       string
	ResendAPIKey       string // có giá trị thì gửi qua HTTPS API của Resend thay cho SMTP
	MailFrom           string
	GoogleClientID     string
	GoogleClientSecret string
	StaticDir          string
	// NotifyDelay: thời gian gộp email thông báo (NOTIFY_DELAY, mặc định 2m, tối thiểu 1s).
	// 0 (chỉ gặp trong test) tắt vòng gửi nền; email chỉ đi khi App.Close.
	NotifyDelay time.Duration
	// TrustProxy: chỉ đặt true khi có reverse proxy tin cậy luôn ghi đè X-Real-IP.
	// Khi true, X-Vercel-Forwarded-For (nếu hợp lệ) cũng được dùng làm IP người dùng cho giới hạn đăng nhập,
	// nhưng người gọi thẳng backend giả được nó nên vẫn có trần theo IP kết nối.
	TrustProxy bool
}

func env(key, def string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return def
}

func Load() (Config, error) {
	c := Config{
		DatabaseURL:        env("DATABASE_URL", ""),
		AppOrigin:          strings.TrimRight(env("APP_ORIGIN", "http://localhost:5173"), "/"),
		Port:               env("PORT", "8080"),
		SMTPHost:           env("SMTP_HOST", "localhost"),
		SMTPUser:           env("SMTP_USER", ""),
		SMTPPassword:       os.Getenv("SMTP_PASSWORD"),
		ResendAPIKey:       env("RESEND_API_KEY", ""),
		MailFrom:           env("MAIL_FROM", "Marko <no-reply@localhost>"),
		GoogleClientID:     env("GOOGLE_CLIENT_ID", ""),
		GoogleClientSecret: env("GOOGLE_CLIENT_SECRET", ""),
		StaticDir:          env("STATIC_DIR", ""),
		TrustProxy:         env("TRUST_PROXY", "") == "true",
	}
	port, err := strconv.Atoi(env("SMTP_PORT", "1025"))
	if err != nil {
		return c, fmt.Errorf("SMTP_PORT không hợp lệ: %w", err)
	}
	c.SMTPPort = port
	c.NotifyDelay, err = time.ParseDuration(env("NOTIFY_DELAY", "2m"))
	if err != nil || c.NotifyDelay < time.Second {
		return c, errors.New("NOTIFY_DELAY phải là khoảng thời gian từ 1s trở lên, ví dụ 2m")
	}
	if c.DatabaseURL == "" {
		return c, errors.New("thiếu DATABASE_URL")
	}
	u, err := url.Parse(c.AppOrigin)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || (u.Path != "" && u.Path != "/") {
		return c, errors.New("APP_ORIGIN phải có dạng http(s)://host[:port]")
	}
	return c, nil
}

// SecureCookies: cookie có cờ Secure khi app chạy trên https.
func (c Config) SecureCookies() bool { return strings.HasPrefix(c.AppOrigin, "https://") }

func (c Config) GoogleEnabled() bool { return c.GoogleClientID != "" && c.GoogleClientSecret != "" }
