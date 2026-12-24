package app_test

import (
	"encoding/base64"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
)

// Đầu file của từng loại ảnh: http.DetectContentType nhận ra, phần còn lại là đệm.
const (
	pngHead  = "\x89PNG\r\n\x1a\n"
	jpegHead = "\xff\xd8\xff\xe0"
	gifHead  = "GIF89a"
	webpHead = "RIFF\x00\x00\x00\x00WEBPVP8 "
	mb       = 1 << 20
)

// imageBytes dựng ảnh n byte có đầu là head; tag đặt sau đầu để các ảnh cùng kích thước khác nhau.
func imageBytes(head string, n int, tag byte) []byte {
	b := make([]byte, n)
	copy(b, head)
	b[len(head)] = tag
	return b
}

func png(tag byte) []byte { return imageBytes(pngHead, 64, tag) }

// dataURI là URI mà server nhúng vào trang cho ảnh (base64, đúng loại).
func dataURI(contentType string, data []byte) string {
	return "data:" + contentType + ";base64," + base64.StdEncoding.EncodeToString(data)
}

func imagesPath(docID uuid.UUID) string { return "/api/documents/" + docID.String() + "/images" }

func (e *env) addImage(u *user, docID uuid.UUID, name string, data []byte) resp {
	e.t.Helper()
	return e.do(http.MethodPost, imagesPath(docID), u, file{name, data})
}

// warnings đọc GET .../warnings của tài liệu.
func (e *env) warnings(u *user, docID uuid.UUID) []struct {
	Code  string `json:"code"`
	Count int    `json:"count"`
} {
	e.t.Helper()
	return decode[warningList](e.t, e.must(e.do(http.MethodGet, "/api/documents/"+docID.String()+"/warnings", u, nil), http.StatusOK)).Warnings
}

// render đọc trang render của version, If-None-Match tuỳ chọn.
func (e *env) render(u *user, vid uuid.UUID, inm string) resp {
	req := newRequest(http.MethodGet, "/api/versions/"+vid.String()+"/render", nil)
	if inm != "" {
		req.Header.Set("If-None-Match", inm)
	}
	return e.serve(req, u)
}

func TestImageFormatsEmbedAndClearWarnings(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Ảnh")
	docID, vid := e.uploadDoc(admin, pid, "anh.md", "![png](a.png)\n\n![jpg](b.jpg)\n\n![gif](c.gif)\n\n![webp](d.webp)\n")
	imgs := []struct {
		name, ct string
		data     []byte
	}{
		{"a.png", "image/png", imageBytes(pngHead, 64, 1)},
		{"b.jpg", "image/jpeg", imageBytes(jpegHead, 64, 2)},
		{"c.gif", "image/gif", imageBytes(gifHead, 64, 3)},
		{"d.webp", "image/webp", imageBytes(webpHead, 64, 4)},
	}
	for i, img := range imgs {
		r := e.must(e.addImage(admin, docID, img.name, img.data), http.StatusOK)
		want := 1
		if i == len(imgs)-1 {
			want = 0
		}
		if got := decode[warningList](t, r).Warnings; len(got) != want {
			t.Errorf("sau %s: %d cảnh báo, muốn %d", img.name, len(got), want)
		}
	}
	if w := e.warnings(admin, docID); len(w) != 0 {
		t.Errorf("còn cảnh báo sau khi đủ ảnh: %+v", w)
	}
	page := e.must(e.render(admin, vid, ""), http.StatusOK)
	for _, img := range imgs {
		if !strings.Contains(string(page.body), dataURI(img.ct, img.data)) {
			t.Errorf("trang render thiếu ảnh %s", img.name)
		}
	}
}

func TestImageRejectsNonImagesAndBadSizes(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Từ chối")
	docID, _ := e.uploadDoc(admin, pid, "a.md", "![a](a.png)\n")
	cases := []struct {
		name   string
		data   []byte
		status int
		code   string
	}{
		{"a.png", []byte(`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`), 415, "UNSUPPORTED_FILE"},
		{"a.png", []byte("<!DOCTYPE html><html><body>x</body></html>"), 415, "UNSUPPORTED_FILE"},
		{"a.png", []byte("chữ thường"), 415, "UNSUPPORTED_FILE"},
		{"a.png", imageBytes("BM", 64, 1), 415, "UNSUPPORTED_FILE"},
		{"a.png", nil, 415, "UNSUPPORTED_FILE"},
		{"a.png", imageBytes(pngHead, 2*mb+1, 1), 413, "FILE_TOO_LARGE"},
	}
	for _, c := range cases {
		r := e.addImage(admin, docID, c.name, c.data)
		if r.status != c.status || r.code() != c.code {
			t.Errorf("%d byte: HTTP %d %q, muốn %d %s", len(c.data), r.status, r.code(), c.status, c.code)
		}
	}
	// Ảnh hợp lệ nhưng tài liệu không dùng tên này: 400.
	if r := e.addImage(admin, docID, "khong-dung.png", png(9)); r.status != 400 || r.code() != "INVALID_INPUT" {
		t.Errorf("tên không dùng: HTTP %d %q, muốn 400", r.status, r.code())
	}
	if w := e.warnings(admin, docID); len(w) != 1 || w[0].Count != 1 {
		t.Errorf("sau các lỗi, cảnh báo %+v: ảnh a.png vẫn phải thiếu", w)
	}
}

// Hai đường dẫn khác thư mục cùng tên file: không nhúng ảnh nào trong nhóm, nên upload bị 400.
func TestImageRejectsDuplicateFolderNames(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Trùng tên")
	docID, _ := e.uploadDoc(admin, pid, "a.md", "![a](x/a.png)\n\n![b](y/a.png)\n")
	if r := e.addImage(admin, docID, "a.png", png(1)); r.status != 400 || r.code() != "INVALID_INPUT" {
		t.Errorf("ảnh trùng tên thư mục: HTTP %d %q, muốn 400", r.status, r.code())
	}
	if w := e.warnings(admin, docID); len(w) != 1 || w[0].Code != "DUPLICATE_IMAGES" {
		t.Errorf("cảnh báo %+v, muốn DUPLICATE_IMAGES", w)
	}
}

// Tổng ảnh đang dùng không quá 7 MB; ảnh thứ 51 của một tài liệu bị 400.
func TestImageCountAndTotalLimits(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Giới hạn")

	var many strings.Builder
	for i := range 51 {
		fmt.Fprintf(&many, "![%d](img%02d.png)\n\n", i, i)
	}
	docMany, _ := e.uploadDoc(admin, pid, "nhieu.md", many.String())
	for i := range 50 {
		e.must(e.addImage(admin, docMany, fmt.Sprintf("img%02d.png", i), png(byte(i))), http.StatusOK)
	}
	if r := e.addImage(admin, docMany, "img50.png", png(50)); r.status != 400 || r.code() != "INVALID_INPUT" {
		t.Errorf("ảnh thứ 51: HTTP %d %q, muốn 400", r.status, r.code())
	}

	docBig, _ := e.uploadDoc(admin, pid, "to.md", "![1](big1.png)\n\n![2](big2.png)\n\n![3](big3.png)\n\n![4](big4.png)\n")
	for i := 1; i <= 3; i++ { // 6 MB, vẫn dưới 7 MB
		e.must(e.addImage(admin, docBig, fmt.Sprintf("big%d.png", i), imageBytes(pngHead, 2*mb, byte(i))), http.StatusOK)
	}
	r := e.addImage(admin, docBig, "big4.png", imageBytes(pngHead, 2*mb, 4))
	if r.status != 413 || r.code() != "FILE_TOO_LARGE" {
		t.Fatalf("ảnh làm tổng quá 7 MB: HTTP %d %q, muốn 413", r.status, r.code())
	}
	w := e.warnings(admin, docBig)
	if len(w) != 1 || w[0].Code != "RELATIVE_IMAGES" || w[0].Count != 1 {
		t.Errorf("sau khi từ chối, cảnh báo %+v, muốn 1 ảnh còn thiếu", w)
	}
}

// Version mới không cần upload lại ảnh: v2 hiện ảnh cũ, không cảnh báo. Thay ảnh ở v2 không đổi v1.
func TestImagesAcrossVersions(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	member := e.newUser("Thành viên")
	outsider := e.newUser("Người ngoài")
	pid := e.newProject(admin, "Phiên bản")
	e.addMember(pid, member, "member")
	imgA, imgB := png(10), png(20)

	docID, v1 := e.uploadDoc(admin, pid, "a.md", "# Ảnh\n\n![a](a.png)\n")
	e.must(e.addImage(admin, docID, "a.png", imgA), http.StatusOK)

	v2Res := e.must(e.do(http.MethodPost, "/api/documents/"+docID.String()+"/versions", admin, file{"a.md", []byte("# Ảnh\n\n![a](a.png)\n\nBản mới")}), http.StatusCreated)
	if !strings.Contains(string(v2Res.body), `"warnings":[]`) {
		t.Errorf("version mới dùng lại ảnh vẫn báo thiếu: %s", v2Res.body)
	}
	v2 := query[uuid.UUID](e, `select id from document_versions where document_id=$1 and number=2`, docID)

	r1 := e.must(e.render(admin, v1, ""), http.StatusOK)
	r2 := e.must(e.render(admin, v2, ""), http.StatusOK)
	if !strings.Contains(string(r2.body), dataURI("image/png", imgA)) {
		t.Fatalf("v2 không hiện ảnh cũ")
	}
	etag1, etag2 := r1.header.Get("ETag"), r2.header.Get("ETag")

	// Thay ảnh khi version mới nhất là v2: ảnh mới chỉ gắn với v2.
	e.must(e.addImage(admin, docID, "a.png", imgB), http.StatusOK)

	r1After := e.must(e.render(admin, v1, ""), http.StatusOK)
	if string(r1After.body) != string(r1.body) || r1After.header.Get("ETag") != etag1 {
		t.Errorf("thay ảnh ở v2 làm đổi byte hoặc ETag của v1")
	}
	if !strings.Contains(string(r1After.body), dataURI("image/png", imgA)) {
		t.Errorf("v1 không còn ảnh cũ của chính nó")
	}
	r2After := e.must(e.render(admin, v2, ""), http.StatusOK)
	etag2New := r2After.header.Get("ETag")
	if etag2New == etag2 {
		t.Errorf("thay ảnh ở v2 không đổi ETag của v2")
	}
	if !strings.Contains(string(r2After.body), dataURI("image/png", imgB)) || strings.Contains(string(r2After.body), dataURI("image/png", imgA)) {
		t.Errorf("v2 sau khi thay ảnh không hiện đúng ảnh mới")
	}

	// ETag cũ của v2 vẫn cho member 200 (nội dung đã đổi); ETag mới cho 304; người ngoài bị 404.
	if r := e.render(member, v2, etag2); r.status != http.StatusOK {
		t.Errorf("member với ETag cũ: HTTP %d, muốn 200", r.status)
	}
	if r := e.render(member, v2, etag2New); r.status != http.StatusNotModified || len(r.body) != 0 {
		t.Errorf("member với ETag mới: HTTP %d, muốn 304 rỗng", r.status)
	}
	if r := e.render(outsider, v2, etag2New); r.status != http.StatusNotFound {
		t.Errorf("người ngoài với ETag mới: HTTP %d, muốn 404", r.status)
	}
}

// Ảnh không làm đổi tải về: file gốc giữ src tương đối. Xoá tài liệu xoá luôn ảnh.
func TestImagesDownloadAndDelete(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Tải về ảnh")
	const src = "# Ảnh\n\n![a](a.png)\n"
	docID, vid := e.uploadDoc(admin, pid, "a.md", src)
	e.must(e.addImage(admin, docID, "a.png", png(5)), http.StatusOK)

	dl := e.must(e.do(http.MethodGet, "/api/versions/"+vid.String()+"/download", admin, nil), http.StatusOK)
	if string(dl.body) != src {
		t.Errorf("file tải về khác file gốc: %q", dl.body)
	}

	e.must(e.do(http.MethodDelete, "/api/documents/"+docID.String(), admin, nil), http.StatusNoContent)
	if n := query[int](e, `select count(*) from document_images where document_id=$1`, docID); n != 0 {
		t.Errorf("sau khi xoá tài liệu còn %d ảnh", n)
	}
}

func TestImageUploadRequiresOrigin(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Origin")
	docID, _ := e.uploadDoc(admin, pid, "a.md", "![a](a.png)\n")
	req := newRequest(http.MethodPost, imagesPath(docID), file{"a.png", png(1)})
	req.Header.Del("Origin")
	if r := e.serve(req, admin); r.status != http.StatusForbidden {
		t.Errorf("thiếu Origin: HTTP %d, muốn 403", r.status)
	}
}

// Giới hạn 200 ảnh mỗi giờ mỗi người (429), tách khỏi 60 upload tài liệu.
func TestImageRateLimit(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Tần suất")
	docID, _ := e.uploadDoc(admin, pid, "a.md", "![a](a.png)\n")
	for i := range 200 {
		if r := e.addImage(admin, docID, "a.png", png(byte(i))); r.status != http.StatusOK {
			t.Fatalf("ảnh %d: HTTP %d %q, muốn 200", i+1, r.status, r.code())
		}
	}
	if r := e.addImage(admin, docID, "a.png", png(0)); r.status != http.StatusTooManyRequests || r.code() != "RATE_LIMITED" {
		t.Errorf("ảnh thứ 201: HTTP %d %q, muốn 429", r.status, r.code())
	}
}

// 20 ảnh không làm giảm hạn mức upload tài liệu: vẫn đủ 60 upload, upload thứ 61 bị 429.
func TestImagesDoNotUseDocumentUploadQuota(t *testing.T) {
	e := newEnv(t)
	admin := e.newUser("Quản trị")
	pid := e.newProject(admin, "Hạn mức")
	var refs strings.Builder
	for i := range 20 {
		fmt.Fprintf(&refs, "![%d](p%02d.png)\n\n", i, i)
	}
	docID, _ := e.uploadDoc(admin, pid, "nhieu.md", refs.String())
	for i := range 20 {
		e.must(e.addImage(admin, docID, fmt.Sprintf("p%02d.png", i), png(byte(i))), http.StatusOK)
	}
	for i := 1; i < 60; i++ { // đã có 1 upload ở trên
		e.must(e.do(http.MethodPost, "/api/projects/"+pid.String()+"/documents", admin, file{"x.md", []byte(fmt.Sprintf("# Số %d", i))}), http.StatusCreated)
	}
	if r := e.do(http.MethodPost, "/api/projects/"+pid.String()+"/documents", admin, file{"x.md", []byte("# Thừa")}); r.status != http.StatusTooManyRequests || r.code() != "RATE_LIMITED" {
		t.Errorf("upload thứ 61: HTTP %d %q, muốn 429 RATE_LIMITED", r.status, r.code())
	}
}
