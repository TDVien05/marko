package httpx

import (
	"net/http/httptest"
	"testing"
)

func TestClientIP(t *testing.T) {
	r := httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "100.64.0.2:1234"
	r.Header.Set("X-Real-IP", "203.0.113.9")
	if got := ClientIP(r, false); got != "100.64.0.2" {
		t.Errorf("không tin proxy: %s", got)
	}
	if got := ClientIP(r, true); got != "203.0.113.9" {
		t.Errorf("tin proxy: %s", got)
	}
	r.Header.Set("X-Real-IP", "rác")
	if got := ClientIP(r, true); got != "100.64.0.2" {
		t.Errorf("header sai phải về RemoteAddr: %s", got)
	}
}

func TestVercelClientIP(t *testing.T) {
	cases := []struct {
		name   string
		header string
		trust  bool
		want   string
	}{
		{"không tin proxy", "203.0.113.9", false, ""},
		{"IPv4", "203.0.113.9", true, "203.0.113.9"},
		{"IPv6", "2001:db8::1", true, "2001:db8::1"},
		{"rác", "rác", true, ""},
		{"nhiều IP", "1.1.1.1, 2.2.2.2", true, ""},
		{"không có header", "", true, ""},
	}
	for _, tc := range cases {
		r := httptest.NewRequest("GET", "/", nil)
		if tc.header != "" {
			r.Header.Set("X-Vercel-Forwarded-For", tc.header)
		}
		if got := VercelClientIP(r, tc.trust); got != tc.want {
			t.Errorf("%s: %q, muốn %q", tc.name, got, tc.want)
		}
	}
}
