package document

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"math"
	"net/http"
	"path"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/text/unicode/norm"

	"marko/internal/features/document/render"
	"marko/internal/features/member"
	"marko/internal/features/notification"
	"marko/internal/features/project"
	"marko/internal/platform/config"
	"marko/internal/platform/db"
	"marko/internal/platform/httpx"
	"marko/internal/platform/mail"
	"marko/internal/platform/ratelimit"
)

const (
	MaxFileBytes  = 2 << 20
	maxImages     = 50      // ảnh đang dùng của một tài liệu
	maxImageTotal = 7 << 20 // tổng byte ảnh đang dùng (base64 còn khoảng 9,4 MB, dưới render.MaxEmbedBytes)
	latestVersion = math.MaxInt32
	imagesPerHour = 200

	previewsPerHour = 120

	renderPerHour = 2 * 60 * 1000    // ms render mỗi người mỗi giờ
	heavyFor      = 10 * time.Minute // nhớ version không render nổi, để lần mở sau trả lỗi ngay

	guestKey           = "render-guests" // ngân sách render chung của mọi khách
	guestRenderPerHour = 20 * 60 * 1000  // ms mỗi giờ
)

var imageTypes = map[string]bool{"image/png": true, "image/jpeg": true, "image/gif": true, "image/webp": true}

type Service struct {
	pool     *pgxpool.Pool
	repo     Repository
	members  *member.Service
	projects *project.Service
	notifier *notification.Service
	renderer *render.Renderer
	limiter  *ratelimit.Limiter
	gate     *gate
	heavy    sync.Map // version ID -> lúc render bị dừng
	previews previews
	cfg      config.Config
	mailer   mail.Mailer
}

func NewService(pool *pgxpool.Pool, members *member.Service, projects *project.Service, notifier *notification.Service, r *render.Renderer,
	lim *ratelimit.Limiter, cfg config.Config, mailer mail.Mailer) *Service {
	return &Service{pool: pool, members: members, projects: projects, notifier: notifier, renderer: r, limiter: lim, gate: newGate(), cfg: cfg, mailer: mailer}
}

func formatOf(filename string) string {
	switch strings.ToLower(path.Ext(filename)) {
	case ".md", ".markdown":
		return "markdown"
	case ".html", ".htm":
		return "html"
	}
	return ""
}

func cleanFilename(name string) string {
	name = path.Base(strings.ReplaceAll(name, `\`, "/"))
	name = strings.TrimSpace(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return -1
		}
		return r
	}, name))
	if r := []rune(name); len(r) > 200 {
		name = string(r[:200])
	}
	if name == "." || name == "/" {
		return ""
	}
	return name
}

func truncRunes(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return strings.TrimSpace(string(r[:n]))
	}
	return s
}

type prepared struct {
	filename string
	format   string
	content  string
	title    string
	page     render.Page
}

// renderPage render trong tiến trình con, xếp hàng theo meter (người dùng, hoặc IP băm với khách). Không gọi khi đang giữ transaction.
// Hạn tỉ lệ với dung lượng: file bình thường tốn dưới 2 µs mỗi byte, mẫu nặng tốn thời gian tăng nhanh hơn dung lượng.
// Tài liệu đã nhận (upload=false) được gấp đôi, để mở lại được cả khi máy bận hơn lúc upload.
// Khách còn bị trần chung guestRenderPerHour và chỉ chiếm tối đa một lượt đọc, để người đăng nhập luôn còn chỗ.
func (s *Service) renderPage(ctx context.Context, meter uuid.UUID, format, content string, upload bool, embed render.Embed, guest bool) (render.Page, error) {
	slots, limit := []chan struct{}{s.gate.uploads}, 2*time.Second+time.Duration(len(content))*6*time.Microsecond
	if !upload {
		slots, limit = []chan struct{}{s.gate.reads}, 2*limit
	}
	if guest {
		// Chỉ hỏi còn chỗ không (cộng 0): hết trần thì IP giả không tạo thêm bộ đếm trong bộ nhớ.
		if !s.limiter.Allow(guestKey, 0, guestRenderPerHour-1, time.Hour) {
			return render.Page{}, httpx.RateLimited()
		}
		slots = []chan struct{}{s.gate.guests, s.gate.reads}
	}
	leave, err := s.gate.enter(ctx, meter, slots...)
	if err != nil {
		return render.Page{}, err
	}
	defer leave()
	// Giữ trước cả hạn, xong thì trả lại phần chưa dùng.
	key, hold := "render:"+meter.String(), int(limit.Milliseconds())
	if !s.limiter.Allow(key, hold, renderPerHour, time.Hour) {
		return render.Page{}, httpx.RateLimited()
	}
	if guest && !s.limiter.Allow(guestKey, hold, guestRenderPerHour, time.Hour) {
		s.limiter.Allow(key, -hold, renderPerHour, time.Hour)
		return render.Page{}, httpx.RateLimited()
	}
	start := time.Now()
	rctx, cancel := context.WithTimeout(ctx, limit)
	defer cancel()
	page, err := s.renderer.RenderIsolated(rctx, format, content, embed)
	spare := int(time.Since(start).Milliseconds()) - hold
	s.limiter.Allow(key, spare, renderPerHour, time.Hour)
	if guest {
		s.limiter.Allow(guestKey, spare, guestRenderPerHour, time.Hour)
	}
	switch {
	case errors.Is(err, render.ErrTooDeep):
		return page, httpx.New(400, "DOCUMENT_TOO_COMPLEX", "File có thẻ HTML lồng nhau quá 512 cấp nên không hiển thị được. Hãy đóng các thẻ còn thiếu hoặc bớt lồng nhau.")
	case errors.Is(err, render.ErrTooComplex):
		return page, errTooComplex
	}
	return page, err
}

var errTooComplex = httpx.New(400, "DOCUMENT_TOO_COMPLEX", "Tài liệu quá phức tạp nên Marko không hiển thị được, ví dụ bảng quá nhiều cột hoặc quá nhiều ký hiệu định dạng chưa đóng. Hãy chia nhỏ hoặc sửa file.")

// prepare kiểm tra và chuẩn hoá file upload: đuôi, dung lượng, UTF-8, NUL, BOM, xuống dòng, NFC, có nội dung.
func (s *Service) prepare(ctx context.Context, actor uuid.UUID, filename string, data []byte, edit bool, embed render.Embed) (*prepared, error) {
	filename = cleanFilename(filename)
	format := formatOf(filename)
	if format == "" {
		return nil, httpx.New(415, "UNSUPPORTED_FILE", "Chỉ nhận file .md, .markdown, .html và .htm.")
	}
	if len(data) > MaxFileBytes {
		return nil, httpx.New(413, "FILE_TOO_LARGE", "File lớn hơn 2 MB.")
	}
	if !utf8.Valid(data) || strings.ContainsRune(string(data), 0) {
		return nil, httpx.New(415, "UNSUPPORTED_FILE", "File phải là văn bản UTF-8 hợp lệ và không chứa ký tự NUL.")
	}
	text := strings.TrimPrefix(string(data), "\ufeff")
	text = strings.ReplaceAll(strings.ReplaceAll(text, "\r\n", "\n"), "\r", "\n")
	text = norm.NFC.String(text)
	empty := httpx.New(400, "EMPTY_DOCUMENT", "File không có nội dung để hiển thị.")
	if strings.TrimSpace(text) == "" {
		return nil, empty
	}
	renderAs := format
	if edit {
		renderAs = render.FormatHTMLEdit
	}
	page, err := s.renderPage(ctx, actor, renderAs, text, true, embed, false)
	if err != nil {
		return nil, err
	}
	if page.Empty {
		return nil, empty
	}
	title := truncRunes(strings.TrimSpace(page.Title), 200)
	if title == "" {
		title = truncRunes(strings.TrimSuffix(filename, path.Ext(filename)), 200)
	}
	if title == "" {
		title = "Tài liệu không tên"
	}
	return &prepared{filename: filename, format: format, content: text, title: title, page: page}, nil
}

func (s *Service) allowUpload(actor uuid.UUID) error {
	if !s.limiter.Allow("upload:"+actor.String(), 1, 60, time.Hour) {
		return httpx.RateLimited()
	}
	return nil
}

func (s *Service) List(ctx context.Context, actor, pid uuid.UUID) ([]Doc, error) {
	if _, err := s.members.RequireMember(ctx, pid, actor); err != nil {
		return nil, err
	}
	return s.repo.ListDocs(ctx, s.pool, pid)
}

func (s *Service) Create(ctx context.Context, actor, pid uuid.UUID, filename string, data []byte) (UploadResult, error) {
	if err := s.members.RequireAdmin(ctx, pid, actor); err != nil {
		return UploadResult{}, err
	}
	if err := s.allowUpload(actor); err != nil {
		return UploadResult{}, err
	}
	p, err := s.prepare(ctx, actor, filename, data, false, nil)
	if err != nil {
		return UploadResult{}, err
	}
	docID := uuid.New()
	err = db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		// Khoá project trước mọi khoá khác (cùng thứ tự với comment và xoá tài khoản).
		if err := s.projects.Touch(ctx, tx, pid); err != nil {
			return err
		}
		if err := s.repo.InsertDoc(ctx, tx, docID, pid, p.title, p.format, actor); err != nil {
			return err
		}
		return s.repo.InsertVersion(ctx, tx, uuid.New(), docID, 1, p.filename, p.content, actor)
	})
	if err != nil {
		return UploadResult{}, err
	}
	d, err := s.repo.GetDoc(ctx, s.pool, docID)
	return UploadResult{Document: d, Warnings: p.page.Warnings}, err
}

// VersionInDocument: version phải thuộc đúng tài liệu.
func (s *Service) VersionInDocument(ctx context.Context, q db.DBTX, docID, versionID uuid.UUID) (bool, error) {
	return s.repo.VersionInDoc(ctx, q, docID, versionID)
}

func (s *Service) Get(ctx context.Context, actor, docID uuid.UUID) (DocDetail, error) {
	a, err := s.Access(ctx, s.pool, actor, docID, Viewer)
	if err != nil {
		return DocDetail{}, err
	}
	d, err := s.repo.GetDoc(ctx, s.pool, docID)
	if err != nil {
		return DocDetail{}, err
	}
	vs, err := s.repo.ListVersions(ctx, s.pool, docID)
	if err != nil {
		return DocDetail{}, err
	}
	out := DocDetail{Doc: d, Versions: vs, Role: a.Role, CanShare: a.CanShare, LinkRole: a.LinkRole}
	if a.Member {
		out.Project = &member.ProjectRef{ID: a.ProjectID, Name: a.ProjectName}
	}
	if a.Role == Viewer { // người xem chỉ thấy bản mới nhất và không thấy ai đã sửa
		out.Versions = vs[:1]
		out.Versions[0].UploadedBy = nil
		out.OpenThreadCount, out.UpdatedBy = 0, nil
	}
	return out, nil
}

func (s *Service) Rename(ctx context.Context, actor, docID uuid.UUID, title string) (Doc, error) {
	if _, err := s.Access(ctx, s.pool, actor, docID, Editor); err != nil {
		return Doc{}, err
	}
	title = truncRunes(strings.TrimSpace(title), 200)
	if title == "" || strings.ContainsRune(title, 0) {
		return Doc{}, httpx.Invalid("Tiêu đề không được để trống.")
	}
	if err := s.repo.Rename(ctx, s.pool, docID, title); err != nil {
		return Doc{}, err
	}
	return s.repo.GetDoc(ctx, s.pool, docID)
}

func (s *Service) Delete(ctx context.Context, actor, docID uuid.UUID) error {
	a, err := s.Access(ctx, s.pool, actor, docID, Owner)
	if err != nil {
		return err
	}
	return db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		if err := s.projects.Touch(ctx, tx, a.ProjectID); err != nil { // khoá project trước, xem Create
			return err
		}
		if _, err := s.Access(ctx, tx, actor, docID, Owner); err != nil { // quyền có thể vừa bị gỡ
			return err
		}
		return s.repo.Delete(ctx, tx, docID)
	})
}

// AddVersion thêm version mới. base khác nil (lưu từ trình sửa) thì nội dung giống version mới nhất không tạo version
// (created=false), còn base không phải version mới nhất là xung đột. onSave chạy trong cùng transaction, sau khi khoá
// tài liệu; same báo nội dung giống version mới nhất.
func (s *Service) AddVersion(ctx context.Context, actor, docID uuid.UUID, base *uuid.UUID, filename string, data []byte,
	onSave func(tx pgx.Tx, same bool) error) (res VersionResult, created bool, err error) {
	a, err := s.Access(ctx, s.pool, actor, docID, Editor)
	if err != nil {
		return res, false, err
	}
	if err := s.allowUpload(actor); err != nil {
		return res, false, err
	}
	// Ảnh đã có không tính là thiếu khi version mới dùng lại.
	have, err := s.repo.Images(ctx, s.pool, docID, latestVersion)
	if err != nil {
		return res, false, err
	}
	p, err := s.prepare(ctx, actor, filename, data, false, present(have))
	if err != nil {
		return res, false, err
	}
	vid := uuid.New()
	err = db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		if err := s.projects.Touch(ctx, tx, a.ProjectID); err != nil { // khoá project trước, xem Create
			return err
		}
		// Render ở trên có thể mất hàng chục giây, trong lúc đó quyền sửa có thể đã bị gỡ.
		if _, err := s.Access(ctx, tx, actor, docID, Editor); err != nil {
			return err
		}
		// Khoá dòng documents trước khi cấp số version: hai upload đồng thời nhận số liên tiếp.
		format, found, err := s.repo.LockDoc(ctx, tx, docID)
		if err != nil {
			return err
		}
		if !found {
			return httpx.NotFound()
		}
		if format != p.format {
			return errFormat
		}
		if base != nil {
			latest, same, err := s.repo.LatestIs(ctx, tx, docID, p.content)
			if err != nil {
				return err
			}
			if onSave != nil {
				if err := onSave(tx, same); err != nil {
					return err
				}
			}
			if same {
				vid = latest
				return nil
			}
			if latest != *base {
				return httpx.Conflict("VERSION_CONFLICT", "Tài liệu vừa có version mới do người khác lưu.")
			}
		}
		created = true
		n, err := s.repo.NextNumber(ctx, tx, docID)
		if err != nil {
			return err
		}
		if err := s.repo.InsertVersion(ctx, tx, vid, docID, n, p.filename, p.content, actor); err != nil {
			return err
		}
		if err := s.notifier.RecordVersion(ctx, tx, vid); err != nil {
			return err
		}
		return s.repo.TouchDoc(ctx, tx, docID)
	})
	if err != nil {
		return res, false, err
	}
	v, err := s.repo.GetVersion(ctx, s.pool, vid)
	return VersionResult{Version: v, Warnings: p.page.Warnings}, created, err
}

var errFormat = httpx.Conflict("FORMAT_MISMATCH", "Version mới phải cùng loại file với tài liệu (Markdown hoặc HTML).")

// Preview render nội dung đang sửa như version mới (edit: bản HTML để sửa tại chỗ), giữ kết quả trong bộ nhớ, không ghi gì vào database.
func (s *Service) Preview(ctx context.Context, actor, docID uuid.UUID, edit bool, filename string, data []byte) (PreviewResult, error) {
	if _, err := s.Access(ctx, s.pool, actor, docID, Editor); err != nil {
		return PreviewResult{}, err
	}
	if !s.limiter.Allow("preview:"+actor.String(), 1, previewsPerHour, time.Hour) {
		return PreviewResult{}, httpx.RateLimited()
	}
	d, err := s.repo.GetDoc(ctx, s.pool, docID)
	if errors.Is(err, pgx.ErrNoRows) {
		return PreviewResult{}, httpx.NotFound()
	} else if err != nil {
		return PreviewResult{}, err
	}
	if f := formatOf(cleanFilename(filename)); f != "" && f != d.Format { // đuôi lạ: để prepare báo lỗi
		return PreviewResult{}, errFormat
	}
	if edit && d.Format != "html" {
		return PreviewResult{}, httpx.Invalid("Chỉ tài liệu HTML có bản sửa tại chỗ.")
	}
	imgs, err := s.repo.Images(ctx, s.pool, docID, latestVersion)
	if err != nil {
		return PreviewResult{}, err
	}
	embed, embedErr := s.embedder(ctx, docID, imgs)
	p, err := s.prepare(ctx, actor, filename, data, edit, embed)
	if *embedErr != nil {
		return PreviewResult{}, *embedErr
	}
	if err != nil {
		return PreviewResult{}, err
	}
	v := &preview{id: uuid.New(), user: actor, doc: docID, html: p.page.HTML, csp: p.page.CSP, at: time.Now()}
	s.previews.put(v)
	return PreviewResult{ID: v.id, Warnings: p.page.Warnings, Regions: p.page.Regions}, nil
}

// PreviewPage trả bản xem trước cho đúng người tạo, khi họ còn quyền sửa.
func (s *Service) PreviewPage(ctx context.Context, actor, id uuid.UUID) (html, csp string, err error) {
	p := s.previews.get(id, actor)
	if p == nil {
		return "", "", httpx.NotFound()
	}
	if _, err := s.Access(ctx, s.pool, actor, p.doc, Editor); err != nil {
		return "", "", err
	}
	return p.html, p.csp, nil
}

// versionAccess: version -> tài liệu -> vai trò. Người xem (viewer) chỉ mở được version mới nhất.
func (s *Service) versionAccess(ctx context.Context, actor, vid uuid.UUID) (*versionRef, error) {
	ref, err := s.repo.VersionRef(ctx, s.pool, vid)
	if err != nil {
		return nil, err
	}
	if ref == nil {
		if actor == uuid.Nil {
			return nil, httpx.Unauthenticated()
		}
		return nil, httpx.NotFound()
	}
	a, err := s.Access(ctx, s.pool, actor, ref.DocID, Viewer)
	if err != nil {
		return nil, err
	}
	if a.Role == Viewer && !ref.Latest {
		if actor == uuid.Nil {
			return nil, httpx.Unauthenticated()
		}
		return nil, httpx.NotFound()
	}
	return ref, nil
}

// RenderETag kiểm tra quyền rồi trả ETag; gọi trước khi quyết định 304.
func (s *Service) RenderETag(ctx context.Context, actor, vid uuid.UUID) (etag, csp string, err error) {
	ref, err := s.versionAccess(ctx, actor, vid)
	if err != nil {
		return "", "", err
	}
	imgs, err := s.repo.Images(ctx, s.pool, ref.DocID, ref.Number)
	if err != nil {
		return "", "", err
	}
	etag = vid.String() + "-" + s.renderer.Salt()
	if len(imgs) > 0 { // đổi ảnh thì ETag đổi
		names := make([]string, 0, len(imgs))
		for n := range imgs {
			names = append(names, n)
		}
		sort.Strings(names)
		h := sha256.New()
		for _, n := range names {
			h.Write([]byte(n + "\x00" + imgs[n].ID.String() + "\x00"))
		}
		etag += "-" + hex.EncodeToString(h.Sum(nil)[:8])
	}
	return `"` + etag + `"`, s.renderer.CSP(ref.Format), nil
}

// Render: meter là người dùng, hoặc UUID băm từ IP khi guest.
func (s *Service) Render(ctx context.Context, meter uuid.UUID, guest bool, vid uuid.UUID) (render.Page, error) {
	ref, err := s.repo.VersionRef(ctx, s.pool, vid)
	if err != nil {
		return render.Page{}, err
	}
	if ref == nil {
		return render.Page{}, httpx.NotFound()
	}
	if t, ok := s.heavy.Load(vid); ok && time.Since(t.(time.Time)) < heavyFor {
		return render.Page{}, errTooComplex
	}
	content, err := s.repo.Content(ctx, s.pool, vid)
	if err != nil {
		return render.Page{}, err
	}
	imgs, err := s.repo.Images(ctx, s.pool, ref.DocID, ref.Number)
	if err != nil {
		return render.Page{}, err
	}
	embed, embedErr := s.embedder(ctx, ref.DocID, imgs)
	page, err := s.renderPage(ctx, meter, ref.Format, content, false, embed, guest)
	if *embedErr != nil {
		return render.Page{}, *embedErr
	}
	if err == errTooComplex {
		s.heavy.Store(vid, time.Now())
	}
	return page, err
}

// embedder đọc ảnh từ database để nhúng vào trang. Lỗi đọc nằm ở *error, xem sau khi render xong.
func (s *Service) embedder(ctx context.Context, docID uuid.UUID, imgs map[string]imageMeta) (render.Embed, *error) {
	var qerr error
	total := 0
	return func(key string) (string, bool) {
		m, ok := imgs[key]
		if !ok {
			return "", false
		}
		if qerr != nil || total+m.Size > maxImageTotal {
			return "", true
		}
		ct, data, err := s.repo.ImageData(ctx, s.pool, docID, key, m.Version)
		if err != nil {
			qerr = err
			return "", true
		}
		total += len(data)
		return "data:" + ct + ";base64," + base64.StdEncoding.EncodeToString(data), true
	}, &qerr
}

// present: embed chỉ hỏi ảnh có hay chưa, không đọc data.
func present(have map[string]imageMeta) render.Embed {
	return func(key string) (string, bool) { _, ok := have[key]; return "", ok }
}

// Warnings trả cảnh báo của version mới nhất, tính theo ảnh đã có.
func (s *Service) Warnings(ctx context.Context, actor, docID uuid.UUID) (WarningsResult, error) {
	if _, err := s.Access(ctx, s.pool, actor, docID, Editor); err != nil {
		return WarningsResult{}, err
	}
	format, _, content, err := s.repo.Latest(ctx, s.pool, docID)
	if err != nil {
		return WarningsResult{}, err
	}
	have, err := s.repo.Images(ctx, s.pool, docID, latestVersion)
	if err != nil {
		return WarningsResult{}, err
	}
	page, err := s.renderPage(ctx, actor, format, content, false, present(have), false)
	return WarningsResult{page.Warnings}, err
}

// AddImage thêm hoặc thay ảnh của version mới nhất; ảnh phải được tài liệu dùng.
func (s *Service) AddImage(ctx context.Context, actor, docID uuid.UUID, filename string, data []byte) (WarningsResult, error) {
	a, err := s.Access(ctx, s.pool, actor, docID, Editor)
	if err != nil {
		return WarningsResult{}, err
	}
	if !s.limiter.Allow("image:"+actor.String(), 1, imagesPerHour, time.Hour) {
		return WarningsResult{}, httpx.RateLimited()
	}
	ct := http.DetectContentType(data) // theo nội dung, không theo tên hay header của client
	if !imageTypes[ct] {
		return WarningsResult{}, httpx.New(415, "UNSUPPORTED_FILE", "Chỉ nhận ảnh PNG, JPEG, GIF và WebP.")
	}
	if len(data) > MaxFileBytes {
		return WarningsResult{}, httpx.New(413, "FILE_TOO_LARGE", "Ảnh lớn hơn 2 MB.")
	}
	key := strings.ToLower(norm.NFC.String(cleanFilename(filename)))
	if key == "" {
		return WarningsResult{}, httpx.Invalid("Ảnh phải có tên.")
	}
	// Render trước khi mở transaction: có thể lâu, không được giữ khoá project trong lúc đó.
	format, n, content, err := s.repo.Latest(ctx, s.pool, docID)
	if errors.Is(err, pgx.ErrNoRows) {
		return WarningsResult{}, httpx.NotFound()
	} else if err != nil {
		return WarningsResult{}, err
	}
	have, err := s.repo.Images(ctx, s.pool, docID, latestVersion)
	if err != nil {
		return WarningsResult{}, err
	}
	have[key] = imageMeta{}
	used := map[string]bool{}
	page, err := s.renderPage(ctx, actor, format, content, false, func(k string) (string, bool) {
		used[k] = true
		return present(have)(k)
	}, false)
	if err != nil {
		return WarningsResult{}, err
	}
	if !used[key] {
		return WarningsResult{}, httpx.Invalid("Tài liệu không dùng ảnh tên này, hoặc tên này trùng ở nhiều thư mục.")
	}
	err = db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		if err := s.projects.Touch(ctx, tx, a.ProjectID); err != nil { // khoá project trước, xem Create
			return err
		}
		if _, err := s.Access(ctx, tx, actor, docID, Editor); err != nil { // quyền có thể vừa bị gỡ
			return err
		}
		if _, found, err := s.repo.LockDoc(ctx, tx, docID); err != nil {
			return err
		} else if !found {
			return httpx.NotFound()
		}
		// used tính trên version n; số version đã đổi thì ảnh sẽ gắn nhầm version.
		if next, err := s.repo.NextNumber(ctx, tx, docID); err != nil {
			return err
		} else if next != n+1 {
			return httpx.Conflict("CONFLICT", "Tài liệu vừa có version mới. Hãy thử lại.")
		}
		have, err := s.repo.Images(ctx, tx, docID, latestVersion)
		if err != nil {
			return err
		}
		id := uuid.New()
		have[key] = imageMeta{ID: id, Version: n, Size: len(data)}
		count, total := 0, 0
		for k := range used {
			if m, ok := have[k]; ok {
				count++
				total += m.Size
			}
		}
		if count > maxImages {
			return httpx.Invalid("Tài liệu dùng tối đa 50 ảnh.")
		}
		if total > maxImageTotal {
			return httpx.New(413, "FILE_TOO_LARGE", "Tổng dung lượng ảnh của tài liệu vượt 7 MB.")
		}
		return s.repo.UpsertImage(ctx, tx, id, docID, n, key, ct, data)
	})
	return WarningsResult{page.Warnings}, err
}

func (s *Service) Download(ctx context.Context, actor, vid uuid.UUID) (filename, content string, err error) {
	ref, err := s.versionAccess(ctx, actor, vid)
	if err != nil {
		return "", "", err
	}
	content, err = s.repo.Content(ctx, s.pool, vid)
	return ref.Filename, content, err
}
