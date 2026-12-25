package document

import (
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"strings"
	"unicode"

	"marko/internal/platform/httpx"
)

type Controller struct{ svc *Service }

func NewController(svc *Service) *Controller { return &Controller{svc} }

func (c *Controller) Register(mux *http.ServeMux, auth httpx.Middleware) {
	h := func(f httpx.HandlerFunc) http.Handler { return auth(f) }
	mux.Handle("GET /api/projects/{id}/documents", h(c.list))
	mux.Handle("POST /api/projects/{id}/documents", h(c.create))
	mux.Handle("GET /api/documents/{id}", h(c.get))
	mux.Handle("PATCH /api/documents/{id}", h(c.rename))
	mux.Handle("DELETE /api/documents/{id}", h(c.delete))
	mux.Handle("POST /api/documents/{id}/versions", h(c.addVersion))
	mux.Handle("POST /api/documents/{id}/images", h(c.addImage))
	mux.Handle("GET /api/documents/{id}/warnings", h(c.warnings))
	mux.Handle("GET /api/versions/{id}/render", h(c.render))
	mux.Handle("GET /api/versions/{id}/download", h(c.download))
}

// readUpload đọc part "file" của multipart, giới hạn 2 MB nội dung, không ghi ra đĩa.
func readUpload(w http.ResponseWriter, r *http.Request) (string, []byte, error) {
	r.Body = http.MaxBytesReader(w, r.Body, MaxFileBytes+(256<<10))
	mr, err := r.MultipartReader()
	if err != nil {
		return "", nil, httpx.Invalid("Yêu cầu phải là multipart/form-data có trường file.")
	}
	for {
		part, err := mr.NextPart()
		if errors.Is(err, io.EOF) {
			return "", nil, httpx.Invalid("Thiếu trường file.")
		}
		if err != nil {
			var mbe *http.MaxBytesError
			if errors.As(err, &mbe) {
				return "", nil, httpx.New(413, "FILE_TOO_LARGE", "File lớn hơn 2 MB.")
			}
			return "", nil, httpx.Invalid("Yêu cầu upload không hợp lệ.")
		}
		if part.FormName() != "file" || part.FileName() == "" {
			continue
		}
		return readPart(part)
	}
}

func readPart(part *multipart.Part) (string, []byte, error) {
	data, err := io.ReadAll(io.LimitReader(part, MaxFileBytes+1))
	if err != nil {
		var mbe *http.MaxBytesError
		if errors.As(err, &mbe) {
			return "", nil, httpx.New(413, "FILE_TOO_LARGE", "File lớn hơn 2 MB.")
		}
		return "", nil, httpx.Invalid("Yêu cầu upload không hợp lệ.")
	}
	return part.FileName(), data, nil
}

func (c *Controller) list(w http.ResponseWriter, r *http.Request) error {
	pid, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	out, err := c.svc.List(r.Context(), httpx.Actor(r).ID, pid)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, out)
	return nil
}

func (c *Controller) create(w http.ResponseWriter, r *http.Request) error {
	pid, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	// Kiểm tra quyền trước khi đọc body để người không có quyền không tốn băng thông của server.
	actor := httpx.Actor(r).ID
	if err := c.svc.members.RequireAdmin(r.Context(), pid, actor); err != nil {
		return err
	}
	name, data, err := readUpload(w, r)
	if err != nil {
		return err
	}
	out, err := c.svc.Create(r.Context(), actor, pid, name, data)
	if err != nil {
		return err
	}
	httpx.JSON(w, 201, out)
	return nil
}

func (c *Controller) get(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	out, err := c.svc.Get(r.Context(), httpx.Actor(r).ID, id)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, out)
	return nil
}

func (c *Controller) rename(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	var body struct {
		Title string `json:"title"`
	}
	if err := httpx.Decode(w, r, &body); err != nil {
		return err
	}
	out, err := c.svc.Rename(r.Context(), httpx.Actor(r).ID, id, body.Title)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, out)
	return nil
}

func (c *Controller) delete(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	if err := c.svc.Delete(r.Context(), httpx.Actor(r).ID, id); err != nil {
		return err
	}
	httpx.NoContent(w)
	return nil
}

func (c *Controller) addVersion(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	actor := httpx.Actor(r).ID
	if _, err := c.svc.access(r.Context(), actor, id, true); err != nil {
		return err
	}
	name, data, err := readUpload(w, r)
	if err != nil {
		return err
	}
	out, err := c.svc.AddVersion(r.Context(), actor, id, name, data)
	if err != nil {
		return err
	}
	httpx.JSON(w, 201, out)
	return nil
}

func (c *Controller) addImage(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	actor := httpx.Actor(r).ID
	if _, err := c.svc.access(r.Context(), actor, id, true); err != nil {
		return err
	}
	name, data, err := readUpload(w, r)
	if err != nil {
		return err
	}
	out, err := c.svc.AddImage(r.Context(), actor, id, name, data)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, out)
	return nil
}

func (c *Controller) warnings(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	out, err := c.svc.Warnings(r.Context(), httpx.Actor(r).ID, id)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, out)
	return nil
}

func (c *Controller) render(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	etag, csp, err := c.svc.RenderETag(r.Context(), httpx.Actor(r).ID, id) // quyền được kiểm tra trước 304
	if err != nil {
		return err
	}
	h := w.Header()
	h.Set("Cache-Control", "private, no-cache")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("ETag", etag)
	h.Set("Content-Security-Policy", csp)
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(http.StatusNotModified)
		return nil
	}
	page, err := c.svc.Render(r.Context(), httpx.Actor(r).ID, id)
	if err != nil {
		h.Del("ETag") // trình duyệt không được giữ lỗi rồi nhận 304
		h.Del("Cache-Control")
		return err
	}
	h.Set("Content-Type", "text/html; charset=utf-8")
	_, _ = io.WriteString(w, page.HTML)
	return nil
}

func asciiName(s string) string {
	return strings.Map(func(r rune) rune {
		if r < 0x20 || r > 0x7e || r == '"' || r == '\\' || r == '%' {
			return '_'
		}
		return r
	}, s)
}

func (c *Controller) download(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	name, content, err := c.svc.Download(r.Context(), httpx.Actor(r).ID, id)
	if err != nil {
		return err
	}
	if strings.TrimFunc(asciiName(name), func(r rune) bool { return r == '_' || unicode.IsSpace(r) }) == "" {
		name = "document" + extOf(name)
	}
	h := w.Header()
	h.Set("Content-Type", "application/octet-stream")
	h.Set("Content-Disposition", `attachment; filename="`+asciiName(name)+`"; filename*=UTF-8''`+rfc5987(name))
	h.Set("Cache-Control", "private, no-cache")
	_, _ = io.WriteString(w, content)
	return nil
}

func extOf(name string) string {
	if i := strings.LastIndexByte(name, '.'); i >= 0 {
		return asciiName(name[i:])
	}
	return ""
}

// QueryEscape chỉ để lại chữ, số và "-_.~", đều hợp lệ theo RFC 5987 (PathEscape để sót "@", "=").
func rfc5987(s string) string {
	return strings.ReplaceAll(url.QueryEscape(s), "+", "%20")
}
