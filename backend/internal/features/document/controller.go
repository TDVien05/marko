package document

import (
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"strings"
	"unicode"

	"github.com/google/uuid"

	"marko/internal/platform/httpx"
)

type Controller struct{ svc *Service }

func NewController(svc *Service) *Controller { return &Controller{svc} }

// Register: ba route đọc dùng optional (khách xem được tài liệu có link), mọi route khác cần đăng nhập.
func (c *Controller) Register(mux *http.ServeMux, required, optional httpx.Middleware) {
	h := func(f httpx.HandlerFunc) http.Handler { return required(f) }
	mux.Handle("GET /api/projects/{id}/documents", h(c.list))
	mux.Handle("POST /api/projects/{id}/documents", h(c.create))
	mux.Handle("GET /api/documents/shared", h(c.shared))
	mux.Handle("GET /api/documents/{id}", optional(httpx.HandlerFunc(c.get)))
	mux.Handle("GET /api/documents/{id}/people", h(c.people))
	mux.Handle("GET /api/documents/{id}/sharing", h(c.sharing))
	mux.Handle("POST /api/documents/{id}/shares", h(c.addShares))
	mux.Handle("PATCH /api/documents/{id}/shares", h(c.setShare))
	mux.Handle("DELETE /api/documents/{id}/shares", h(c.removeShare))
	mux.Handle("PATCH /api/documents/{id}/link", h(c.setLink))
	mux.Handle("PATCH /api/documents/{id}", h(c.rename))
	mux.Handle("DELETE /api/documents/{id}", h(c.delete))
	mux.Handle("POST /api/documents/{id}/versions", h(c.addVersion))
	mux.Handle("POST /api/documents/{id}/images", h(c.addImage))
	mux.Handle("GET /api/documents/{id}/warnings", h(c.warnings))
	mux.Handle("POST /api/documents/{id}/preview", h(c.preview))
	mux.Handle("GET /api/previews/{id}/render", h(c.previewPage))
	mux.Handle("GET /api/versions/{id}/render", optional(httpx.HandlerFunc(c.render)))
	mux.Handle("GET /api/versions/{id}/download", optional(httpx.HandlerFunc(c.download)))
}

// ReadUpload đọc part "file" của multipart, giới hạn 2 MB nội dung, không ghi ra đĩa.
func ReadUpload(w http.ResponseWriter, r *http.Request) (string, []byte, error) {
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

// BaseVersion đọc ?base=<versionId>: version mà người dùng bắt đầu sửa. nil nếu không có.
func BaseVersion(r *http.Request) (*uuid.UUID, error) {
	raw := r.URL.Query().Get("base")
	if raw == "" {
		return nil, nil
	}
	id, err := uuid.Parse(raw)
	if err != nil {
		return nil, httpx.Invalid("Tham số base không hợp lệ.")
	}
	return &id, nil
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
	name, data, err := ReadUpload(w, r)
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
	out, err := c.svc.Get(r.Context(), actorID(r), id)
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
	if _, err := c.svc.Access(r.Context(), c.svc.pool, actor, id, Editor); err != nil {
		return err
	}
	base, err := BaseVersion(r)
	if err != nil {
		return err
	}
	name, data, err := ReadUpload(w, r)
	if err != nil {
		return err
	}
	out, created, err := c.svc.AddVersion(r.Context(), actor, id, base, name, data, nil)
	if err != nil {
		return err
	}
	status := 201
	if !created {
		status = 200
	}
	httpx.JSON(w, status, out)
	return nil
}

func (c *Controller) preview(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	actor := httpx.Actor(r).ID
	if _, err := c.svc.Access(r.Context(), c.svc.pool, actor, id, Editor); err != nil {
		return err
	}
	mode := r.URL.Query().Get("mode")
	if mode != "view" && mode != "edit" {
		return httpx.Invalid("Tham số mode phải là view hoặc edit.")
	}
	name, data, err := ReadUpload(w, r)
	if err != nil {
		return err
	}
	out, err := c.svc.Preview(r.Context(), actor, id, mode == "edit", name, data)
	if err != nil {
		return err
	}
	httpx.JSON(w, 201, out)
	return nil
}

func (c *Controller) previewPage(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	html, csp, err := c.svc.PreviewPage(r.Context(), httpx.Actor(r).ID, id)
	if err != nil {
		return err
	}
	h := w.Header()
	h.Set("Cache-Control", "no-store")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", csp)
	h.Set("Content-Type", "text/html; charset=utf-8")
	_, _ = io.WriteString(w, html)
	return nil
}

func (c *Controller) addImage(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	actor := httpx.Actor(r).ID
	if _, err := c.svc.Access(r.Context(), c.svc.pool, actor, id, Editor); err != nil {
		return err
	}
	name, data, err := ReadUpload(w, r)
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
	actor := actorID(r)
	etag, csp, err := c.svc.RenderETag(r.Context(), actor, id) // quyền được kiểm tra trước 304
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
	meter := actor
	if actor == uuid.Nil {
		meter = c.guestMeter(r)
	}
	page, err := c.svc.Render(r.Context(), meter, actor == uuid.Nil, id)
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
	name, content, err := c.svc.Download(r.Context(), actorID(r), id)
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

// actorID là người dùng của request, uuid.Nil với khách (route optional).
func actorID(r *http.Request) uuid.UUID {
	p, _ := httpx.PrincipalFrom(r.Context())
	return p.ID
}

// guestMeter đổi IP khách thành một UUID để dùng chung hàng đợi và hạn mức render. IP không được log hay lưu.
func (c *Controller) guestMeter(r *http.Request) uuid.UUID {
	trust := c.svc.cfg.TrustProxy
	ip := httpx.VercelClientIP(r, trust)
	if ip == "" {
		ip = httpx.ClientIP(r, trust)
	}
	return uuid.NewSHA1(uuid.NameSpaceURL, []byte("guest:"+ip))
}

func (c *Controller) shared(w http.ResponseWriter, r *http.Request) error {
	out, err := c.svc.Shared(r.Context(), httpx.Actor(r).ID)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, out)
	return nil
}

func (c *Controller) people(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	out, err := c.svc.People(r.Context(), httpx.Actor(r).ID, id)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, out)
	return nil
}

func (c *Controller) sharing(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	out, err := c.svc.Sharing(r.Context(), httpx.Actor(r).ID, id)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, out)
	return nil
}

func (c *Controller) addShares(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	var body struct {
		Emails []string `json:"emails"`
		Role   string   `json:"role"`
	}
	if err := httpx.Decode(w, r, &body); err != nil {
		return err
	}
	out, err := c.svc.AddShares(r.Context(), httpx.Actor(r), id, body.Emails, body.Role)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, map[string]any{"results": out})
	return nil
}

func (c *Controller) setShare(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	var body struct {
		Email string `json:"email"`
		Role  string `json:"role"`
	}
	if err := httpx.Decode(w, r, &body); err != nil {
		return err
	}
	out, err := c.svc.SetShareRole(r.Context(), httpx.Actor(r).ID, id, body.Email, body.Role)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, out)
	return nil
}

func (c *Controller) removeShare(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	var body struct {
		Email string `json:"email"`
	}
	if err := httpx.Decode(w, r, &body); err != nil {
		return err
	}
	if err := c.svc.RemoveShare(r.Context(), httpx.Actor(r).ID, id, body.Email); err != nil {
		return err
	}
	httpx.NoContent(w)
	return nil
}

func (c *Controller) setLink(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	var body struct {
		Role string `json:"role"`
	}
	if err := httpx.Decode(w, r, &body); err != nil {
		return err
	}
	if err := c.svc.SetLinkRole(r.Context(), httpx.Actor(r).ID, id, body.Role); err != nil {
		return err
	}
	httpx.JSON(w, 200, map[string]string{"linkRole": body.Role})
	return nil
}
