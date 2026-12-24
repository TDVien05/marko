package app_test

import (
	"bytes"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"testing"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"
)

type warningList struct {
	Warnings []struct {
		Code  string `json:"code"`
		Count int    `json:"count"`
	} `json:"warnings"`
}

func TestUploadRules(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Upload")
	url := "/api/projects/" + pid.String() + "/documents"
	cases := []struct {
		name   string
		data   []byte
		status int
		code   string
	}{
		{"ghi.txt", []byte("# chữ"), 415, "UNSUPPORTED_FILE"},
		{"ghi.md.exe", []byte("# chữ"), 415, "UNSUPPORTED_FILE"},
		{"rong.md", nil, 400, "EMPTY_DOCUMENT"},
		{"khoang-trang.md", []byte(" \n\t "), 400, "EMPTY_DOCUMENT"},
		{"chi-script.md", []byte("<script>alert(1)</script>"), 400, "EMPTY_DOCUMENT"},
		{"trong.html", []byte("<html><head></head><body>  </body></html>"), 400, "EMPTY_DOCUMENT"},
		{"latin1.md", []byte{0xff, 0xfe, 'a'}, 415, "UNSUPPORTED_FILE"},
		{"nul.md", []byte("a\x00b"), 415, "UNSUPPORTED_FILE"},
		{"lon.md", bytes.Repeat([]byte("a"), 2<<20+1), 413, "FILE_TOO_LARGE"},
		{"dung-luong.md", bytes.Repeat([]byte("a"), 2<<20), 201, ""},
		{"hoa.MD", []byte("# Chữ hoa"), 201, ""},
		{"ghi.markdown", []byte("# Markdown"), 201, ""},
		{"trang.HTM", []byte("<p>Xin chào</p>"), 201, ""},
	}
	for _, c := range cases {
		r := e.do(http.MethodPost, url, admin, file{c.name, c.data})
		if r.status != c.status || (c.code != "" && r.code() != c.code) {
			t.Errorf("%s (%d byte): HTTP %d %q, muốn %d %s", c.name, len(c.data), r.status, r.code(), c.status, c.code)
		}
	}
}

// BOM bị bỏ, CRLF và CR lẻ thành LF, tên đã NFD thì lưu NFC.
func TestUploadNormalisesContent(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Chuẩn hoá")
	src := "\ufeff# " + norm.NFD.String("Tiêu đề ệ") + "\r\n\r\nĐoạn\r\n\rCR lẻ\n"
	want := "# " + norm.NFC.String("Tiêu đề ệ") + "\n\nĐoạn\n\nCR lẻ\n"
	docID, vid := e.uploadDoc(admin, pid, "chuan.md", src)

	r := e.do(http.MethodGet, "/api/versions/"+vid.String()+"/download", admin, nil)
	if string(r.body) != want {
		t.Errorf("nội dung lưu %q, muốn %q", r.body, want)
	}
	if title := query[string](e, `select title from documents where id=$1`, docID); title != norm.NFC.String("Tiêu đề ệ") {
		t.Errorf("tiêu đề %q không phải NFC", title)
	}
}

func TestTitlePrecedence(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Tiêu đề")
	cases := []struct{ name, src, want string }{
		{"x.md", "---\ntitle: \"Khung\"\n---\n# H1\n", "Khung"},
		{"x.md", "# Đề mục\n\nchữ", "Đề mục"},
		{"ghi-chu.md", "chỉ có chữ", "ghi-chu"},
		{"p.html", "<html><head><title>Trang</title></head><body><h1>H</h1></body></html>", "Trang"},
		{"p.html", "<html><body><h1>H trong</h1></body></html>", "H trong"},
		{"trang.htm", "<html><body><p>chữ</p></body></html>", "trang"},
	}
	for _, c := range cases {
		r := e.must(e.do(http.MethodPost, "/api/projects/"+pid.String()+"/documents", admin, file{c.name, []byte(c.src)}), http.StatusCreated)
		got := decode[struct {
			Document struct {
				Title string `json:"title"`
			} `json:"document"`
		}](t, r).Document.Title
		if got != c.want {
			t.Errorf("%s: tiêu đề %q, muốn %q", c.name, got, c.want)
		}
	}
}

func TestTitleLimitsAndRename(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Đổi tên")
	long := strings.Repeat("ắ", 250)
	docID, _ := e.uploadDoc(admin, pid, "dai.md", "# "+long)
	if got := query[string](e, `select title from documents where id=$1`, docID); utf8.RuneCountInString(got) != 200 {
		t.Errorf("tiêu đề dài %d ký tự, muốn cắt còn 200", utf8.RuneCountInString(got))
	}

	url := "/api/documents/" + docID.String()
	if r := e.do(http.MethodPatch, url, admin, map[string]string{"title": "   "}); r.status != 400 || r.code() != "INVALID_INPUT" {
		t.Errorf("tiêu đề trống: HTTP %d %s", r.status, r.body)
	}
	r := e.must(e.do(http.MethodPatch, url, admin, map[string]string{"title": long}), http.StatusOK)
	if got := decode[struct {
		Title string `json:"title"`
	}](t, r).Title; utf8.RuneCountInString(got) != 200 {
		t.Errorf("đổi tên dài: %d ký tự, muốn 200", utf8.RuneCountInString(got))
	}
}

// Version mới không đổi tiêu đề, dù H1 khác.
func TestNewVersionKeepsTitle(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Version")
	docID, _ := e.uploadDoc(admin, pid, "a.md", "# Ban đầu\n\nchữ")
	e.must(e.do(http.MethodPost, "/api/documents/"+docID.String()+"/versions", admin, file{"a.md", []byte("# Khác hẳn\n\nchữ")}), http.StatusCreated)
	if got := query[string](e, `select title from documents where id=$1`, docID); got != "Ban đầu" {
		t.Errorf("version mới đổi tiêu đề thành %q", got)
	}
}

func TestFormatMismatchRejectsVersion(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Định dạng")
	docID, _ := e.uploadDoc(admin, pid, "a.md", "# Markdown")
	r := e.do(http.MethodPost, "/api/documents/"+docID.String()+"/versions", admin, file{"a.html", []byte("<p>html</p>")})
	if r.status != 409 || r.code() != "FORMAT_MISMATCH" {
		t.Fatalf("HTML vào tài liệu Markdown: HTTP %d %s, muốn 409 FORMAT_MISMATCH", r.status, r.body)
	}
	if n := query[int](e, `select count(*) from document_versions where document_id=$1`, docID); n != 1 {
		t.Errorf("còn %d version, muốn 1", n)
	}
}

// Hai admin (ở đây 10 request đồng thời) upload version: số version liên tiếp, không trùng, không mất.
func TestConcurrentVersionsGetConsecutiveNumbers(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Đồng thời")
	docID, _ := e.uploadDoc(admin, pid, "a.md", "# Gốc")

	const n = 10
	results := make([]resp, n)
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			body := file{"v.md", []byte(fmt.Sprintf("# Bản %d", i))}
			results[i] = e.serve(newRequest(http.MethodPost, "/api/documents/"+docID.String()+"/versions", body), admin)
		}()
	}
	close(start)
	wg.Wait()
	for i, r := range results {
		if r.status != http.StatusCreated {
			t.Errorf("upload %d: HTTP %d %s", i, r.status, r.body)
		}
	}
	var count, maxN, distinct int
	if err := e.pool.QueryRow(t.Context(), `select count(*), max(number), count(distinct number) from document_versions where document_id=$1`, docID).Scan(&count, &maxN, &distinct); err != nil {
		t.Fatal(err)
	}
	if count != n+1 || maxN != n+1 || distinct != n+1 {
		t.Errorf("số version %d, max %d, khác nhau %d: muốn %d liên tiếp từ 1", count, maxN, distinct, n+1)
	}
}

// Tên file có dấu và ký tự đặc biệt: ASCII fallback in được, filename* là RFC 5987 hợp lệ.
func TestDownloadHeadersWithVietnameseFilename(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Tải về")
	name := "Hướng dẫn (bản 2) @team=x.md"
	_, vid := e.uploadDoc(admin, pid, name, "# Hướng dẫn\n")
	r := e.must(e.do(http.MethodGet, "/api/versions/"+vid.String()+"/download", admin, nil), http.StatusOK)

	if ct := r.header.Get("Content-Type"); ct != "application/octet-stream" {
		t.Errorf("Content-Type %q", ct)
	}
	cd := r.header.Get("Content-Disposition")
	if !strings.HasPrefix(cd, "attachment;") {
		t.Fatalf("Content-Disposition %q không phải attachment", cd)
	}
	ascii := regexp.MustCompile(`filename="([^"]*)"`).FindStringSubmatch(cd)
	if ascii == nil {
		t.Fatalf("thiếu filename ASCII: %q", cd)
	}
	for _, c := range ascii[1] {
		if c < 0x20 || c > 0x7e {
			t.Errorf("filename ASCII có ký tự ngoài ASCII: %q", ascii[1])
			break
		}
	}
	const prefix = "filename*=UTF-8''"
	idx := strings.Index(cd, prefix)
	if idx < 0 {
		t.Fatalf("thiếu filename*: %q", cd)
	}
	ext := cd[idx+len(prefix):]
	if decoded, err := url.PathUnescape(ext); err != nil || decoded != name {
		t.Errorf("filename* giải mã ra %q (lỗi %v), muốn %q", decoded, err, name)
	}
	// RFC 5987 attr-char không gồm @ : = nên các ký tự đó phải được mã hoá.
	if !regexp.MustCompile("^(?:[A-Za-z0-9!#$&+.^_`|~-]|%[0-9A-Fa-f]{2})+$").MatchString(ext) {
		t.Errorf("filename* chứa ký tự không hợp lệ theo RFC 5987: %q", ext)
	}
}

func TestUploadWarnings(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Cảnh báo")
	upload := func(name, src string) resp {
		return e.must(e.do(http.MethodPost, "/api/projects/"+pid.String()+"/documents", admin, file{name, []byte(src)}), http.StatusCreated)
	}
	has := func(ws []struct {
		Code  string `json:"code"`
		Count int    `json:"count"`
	}, code string, count int) bool {
		for _, w := range ws {
			if w.Code == code && w.Count == count {
				return true
			}
		}
		return false
	}

	md := decode[warningList](t, upload("md.md", "![logo](img/logo.png)\n\n<script src=\"app.js\"></script>\n\ntext"))
	if len(md.Warnings) != 2 || !has(md.Warnings, "RELATIVE_IMAGES", 1) || !has(md.Warnings, "SCRIPTS_REMOVED", 1) {
		t.Errorf("cảnh báo Markdown: %+v", md.Warnings)
	}
	html := decode[warningList](t, upload("h.html", `<html><body><img src="a.png"><link rel="stylesheet" href="s.css"><p>x</p></body></html>`))
	if len(html.Warnings) != 2 || !has(html.Warnings, "RELATIVE_IMAGES", 1) || !has(html.Warnings, "RELATIVE_ASSETS", 1) {
		t.Errorf("cảnh báo HTML: %+v", html.Warnings)
	}
	clean := upload("sach.md", "# Sạch\n\nkhông có gì")
	if !strings.Contains(string(clean.body), `"warnings":[]`) {
		t.Errorf("không có cảnh báo phải trả [] chứ không phải null: %s", clean.body)
	}
}

func TestRenderHeadersAndETag(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	path := "/api/versions/" + f.versionID.String() + "/render"
	r := e.must(e.do(http.MethodGet, path, f.member, nil), http.StatusOK)

	want := map[string]string{
		"Cache-Control":          "private, no-cache",
		"Referrer-Policy":        "no-referrer",
		"X-Content-Type-Options": "nosniff",
	}
	for k, v := range want {
		if got := r.header.Get(k); got != v {
			t.Errorf("%s = %q, muốn %q", k, got, v)
		}
	}
	csp := r.header.Get("Content-Security-Policy")
	if !strings.Contains(csp, "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox;") || !strings.Contains(csp, "script-src 'sha256-") {
		t.Errorf("CSP render thiếu sandbox hoặc hash: %q", csp)
	}
	etag := r.header.Get("ETag")
	if etag == "" {
		t.Fatalf("thiếu ETag")
	}

	req := newRequest(http.MethodGet, path, nil)
	req.Header.Set("If-None-Match", etag)
	if r304 := e.serve(req, f.member); r304.status != http.StatusNotModified || len(r304.body) != 0 {
		t.Errorf("If-None-Match khớp: HTTP %d, muốn 304 rỗng", r304.status)
	}

	req = newRequest(http.MethodGet, path, nil)
	req.Header.Set("If-None-Match", etag)
	if r404 := e.serve(req, f.other); r404.status != 404 {
		t.Errorf("người ngoài với ETag khớp: HTTP %d, muốn 404", r404.status)
	}
	if r := e.do(http.MethodGet, path, nil, nil); r.status != 401 {
		t.Errorf("khách đọc render: HTTP %d, muốn 401", r.status)
	}
}

func TestDeleteDocumentRemovesVersionsAndThreads(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	e.must(e.do(http.MethodDelete, "/api/documents/"+f.docID.String(), f.admin, nil), http.StatusNoContent)
	if r := e.do(http.MethodGet, "/api/documents/"+f.docID.String(), f.admin, nil); r.status != 404 {
		t.Errorf("tài liệu đã xoá: HTTP %d, muốn 404", r.status)
	}
	for _, q := range []string{
		`select count(*) from document_versions where document_id=$1`,
		`select count(*) from threads where document_id=$1`,
	} {
		if n := query[int](e, q, f.docID); n != 0 {
			t.Errorf("%s còn %d dòng", q, n)
		}
	}
	if n := query[int](e, `select count(*) from comments where id=$1`, f.commentID); n != 0 {
		t.Errorf("comment của tài liệu đã xoá còn tồn tại")
	}
}
