package httpx

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"strings"

	"github.com/google/uuid"
)

const MaxJSONBytes = 64 << 10

// Decode đọc đúng một giá trị JSON, tối đa 64 KB.
func Decode(w http.ResponseWriter, r *http.Request, dst any) error {
	r.Body = http.MaxBytesReader(w, r.Body, MaxJSONBytes)
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(dst); err != nil {
		var mbe *http.MaxBytesError
		if errors.As(err, &mbe) {
			return Invalid("Nội dung gửi lên quá lớn.")
		}
		return Invalid("Dữ liệu gửi lên không hợp lệ.")
	}
	if _, err := dec.Token(); !errors.Is(err, io.EOF) {
		return Invalid("Dữ liệu gửi lên không hợp lệ.")
	}
	return nil
}

// PathUUID đọc UUID từ path; sai định dạng là 404.
func PathUUID(r *http.Request, name string) (uuid.UUID, error) {
	id, err := uuid.Parse(r.PathValue(name))
	if err != nil {
		return uuid.Nil, NotFound()
	}
	return id, nil
}

// ClientIP chỉ dùng RemoteAddr, trừ khi trustProxy: khi đó lấy X-Real-IP do proxy ghi đè.
// Không dùng X-Forwarded-For vì trên Railway nó có thể chứa IP của hạ tầng ở cuối.
func ClientIP(r *http.Request, trustProxy bool) string {
	if trustProxy {
		if ip := net.ParseIP(strings.TrimSpace(r.Header.Get("X-Real-IP"))); ip != nil {
			return ip.String()
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// VercelClientIP là IP trình duyệt do Vercel ghi khi chuyển tiếp /api; "" nếu không có hoặc sai.
// Người gọi thẳng backend giả được header này, nên luôn phải kèm trần theo ClientIP.
func VercelClientIP(r *http.Request, trustProxy bool) string {
	if trustProxy {
		if ip := net.ParseIP(strings.TrimSpace(r.Header.Get("X-Vercel-Forwarded-For"))); ip != nil {
			return ip.String()
		}
	}
	return ""
}

// Principal là người dùng đã đăng nhập của request hiện tại.
type Principal struct {
	ID        uuid.UUID
	Email     string
	Name      string
	AvatarURL *string
}

type ctxKey struct{}

func WithPrincipal(ctx context.Context, p Principal) context.Context {
	return context.WithValue(ctx, ctxKey{}, p)
}

func PrincipalFrom(ctx context.Context) (Principal, bool) {
	p, ok := ctx.Value(ctxKey{}).(Principal)
	return p, ok
}

// Actor lấy người dùng đã được middleware xác thực; panic nếu route quên bọc middleware.
func Actor(r *http.Request) Principal {
	p, ok := PrincipalFrom(r.Context())
	if !ok {
		panic("httpx: route thiếu middleware xác thực")
	}
	return p
}
