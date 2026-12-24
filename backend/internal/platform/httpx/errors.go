// Package httpx chứa lỗi ứng dụng, middleware và tiện ích HTTP dùng chung.
// Mọi lỗi được ánh xạ sang HTTP ở duy nhất một chỗ: WriteError.
package httpx

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"

	"github.com/jackc/pgx/v5/pgconn"
)

// Error là lỗi nghiệp vụ có kèm mã HTTP và mã máy đọc được.
type Error struct {
	Status  int
	Code    string
	Message string
}

func (e *Error) Error() string { return e.Code + ": " + e.Message }

func New(status int, code, msg string) *Error { return &Error{status, code, msg} }

func Invalid(msg string) *Error { return New(400, "INVALID_INPUT", msg) }
func Unauthenticated() *Error {
	return New(401, "UNAUTHENTICATED", "Bạn cần đăng nhập để tiếp tục.")
}
func Forbidden() *Error {
	return New(403, "FORBIDDEN", "Bạn không có quyền thực hiện thao tác này.")
}
func NotFound() *Error { return New(404, "NOT_FOUND", "Không tìm thấy nội dung.") }
func Conflict(code, msg string) *Error {
	return New(409, code, msg)
}
func Gone(code, msg string) *Error { return New(410, code, msg) }
func RateLimited() *Error {
	return New(429, "RATE_LIMITED", "Bạn thao tác quá nhanh. Vui lòng thử lại sau.")
}

type errBody struct {
	Error struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	} `json:"error"`
}

func writeErr(w http.ResponseWriter, e *Error) {
	var b errBody
	b.Error.Code, b.Error.Message = e.Code, e.Message
	JSON(w, e.Status, b)
}

// WriteError ánh xạ error bất kỳ thành phản hồi JSON.
func WriteError(w http.ResponseWriter, r *http.Request, err error) {
	var ae *Error
	if errors.As(err, &ae) {
		writeErr(w, ae)
		return
	}
	var mbe *http.MaxBytesError
	if errors.As(err, &mbe) {
		writeErr(w, New(413, "FILE_TOO_LARGE", "Nội dung gửi lên quá lớn."))
		return
	}
	var pe *pgconn.PgError
	if errors.As(err, &pe) {
		if pe.Code == "23503" { // khoá ngoại: tài nguyên cha vừa bị xoá
			writeErr(w, NotFound())
			return
		}
		// Không ghi pe.Message/Detail: có thể chứa giá trị dữ liệu.
		slog.Error("lỗi database", "route", r.Pattern, "sqlstate", pe.Code, "constraint", pe.ConstraintName)
	} else {
		slog.Error("lỗi xử lý", "route", r.Pattern, "err", err.Error())
	}
	writeErr(w, New(500, "INTERNAL", "Đã có lỗi xảy ra. Vui lòng thử lại sau."))
}

func JSON(w http.ResponseWriter, status int, v any) {
	b, err := json.Marshal(v)
	if err != nil {
		slog.Error("không mã hoá được JSON", "err", err.Error())
		http.Error(w, `{"error":{"code":"INTERNAL","message":"Đã có lỗi xảy ra."}}`, 500)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	if w.Header().Get("Cache-Control") == "" {
		w.Header().Set("Cache-Control", "no-store")
	}
	w.WriteHeader(status)
	_, _ = w.Write(b)
}

func NoContent(w http.ResponseWriter) { w.WriteHeader(http.StatusNoContent) }
