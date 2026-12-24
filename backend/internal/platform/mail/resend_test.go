package mail

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestResendSend(t *testing.T) {
	calls, replies := 0, []int{429, 200}
	var got map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer k" {
			t.Errorf("Authorization = %q", r.Header.Get("Authorization"))
		}
		_ = json.NewDecoder(r.Body).Decode(&got)
		w.WriteHeader(replies[calls])
		_, _ = w.Write([]byte(`{"message":"domain is not verified"}`))
		calls++
	}))
	defer srv.Close()
	m := &Resend{APIKey: "k", From: "Marko <a@b.co>", URL: srv.URL}

	if err := m.Send(context.Background(), Message{To: "x@y.co", Subject: "Chào\r\nBcc: z", Text: "t", HTML: "<p>h</p>"}); err != nil {
		t.Fatalf("429 rồi 200 phải thành công: %v", err)
	}
	if calls != 2 || got["from"] != "Marko <a@b.co>" || got["html"] != "<p>h</p>" || strings.ContainsAny(got["subject"].(string), "\r\n") {
		t.Fatalf("calls=%d payload=%v", calls, got)
	}

	calls, replies = 0, []int{403}
	if err := m.Send(context.Background(), Message{To: "x@y.co"}); err == nil || !strings.Contains(err.Error(), "not verified") || calls != 1 {
		t.Fatalf("403 phải báo lỗi ngay, không thử lại: err=%v calls=%d", err, calls)
	}
}
