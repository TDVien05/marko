package mail

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"
)

// Resend gửi qua HTTPS API, cho nơi chặn SMTP (Railway gói Free, Trial, Hobby).
type Resend struct {
	APIKey string
	From   string
	URL    string // trống thì dùng API thật
}

const resendURL = "https://api.resend.com/emails"

func (r *Resend) Send(ctx context.Context, m Message) error {
	body, err := json.Marshal(map[string]any{
		"from": r.From, "to": []string{m.To}, "subject": clean(m.Subject), "text": m.Text, "html": m.HTML,
	})
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	for attempt := 1; ; attempt++ {
		status, msg, err := r.post(ctx, body)
		if err != nil {
			return err
		}
		if status < 300 {
			return nil
		}
		// Resend giới hạn số request mỗi giây; mời nhiều người một lúc có thể chạm mức này.
		if status != http.StatusTooManyRequests || attempt == 4 {
			return fmt.Errorf("resend trả về %d: %s", status, msg)
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(time.Second):
		}
	}
}

func (r *Resend) post(ctx context.Context, body []byte) (status int, msg string, err error) {
	url := r.URL
	if url == "" {
		url = resendURL
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return 0, "", err
	}
	req.Header.Set("Authorization", "Bearer "+r.APIKey)
	req.Header.Set("Content-Type", "application/json")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return 0, "", err
	}
	defer res.Body.Close()
	var out struct {
		Message string `json:"message"`
	}
	_ = json.NewDecoder(io.LimitReader(res.Body, 64<<10)).Decode(&out)
	return res.StatusCode, out.Message, nil
}
