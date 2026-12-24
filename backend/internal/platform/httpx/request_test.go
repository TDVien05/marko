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
