package render

import (
	"context"
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"

	"golang.org/x/net/html"
)

func rep(s string, n int) string { return strings.Repeat(s, n/len(s)+1)[:n] }

// Mã heading phải giữ nguyên thuật toán cũ: trùng thì thêm -1, -2, và không đụng ID đã có sẵn như "a-1".
func TestHeadingIDsStayUniqueInOrder(t *testing.T) {
	r := newTestRenderer(t)
	page, err := r.Render("markdown", "# a\n\n# a\n\n# a-1\n\n# a\n\n# a\n\n# a\n")
	if err != nil {
		t.Fatal(err)
	}
	var ids []string
	for _, h := range findAll(parseDoc(t, page.HTML), byTag("h1")) {
		id, _ := attr(h, "id")
		ids = append(ids, id)
	}
	// Heading "a-1" có sẵn phải tạo a-1-1 chứ không trùng với a-1 đã dùng.
	want := []string{"a", "a-1", "a-1-1", "a-2", "a-3", "a-4"}
	if !reflect.DeepEqual(ids, want) {
		t.Errorf("id heading %q, muốn %q", ids, want)
	}
}

// 2 MB toàn heading trùng tên phải xong trong hạn upload của document.renderPage (2 giây + 6 µs mỗi byte). Đo khi máy rảnh: 2,4–3,2 giây.
func TestRenderIsolatedTwoMBHeadingsWithinUploadLimit(t *testing.T) {
	r := newTestRenderer(t)
	const limit = 2*time.Second + (2<<20)*6*time.Microsecond
	t0 := time.Now()
	page, err := r.RenderIsolated(context.Background(), "markdown", rep("# a\n", 2<<20), nil)
	if err != nil {
		t.Fatalf("RenderIsolated: %v", err)
	}
	if d := time.Since(t0); d > limit {
		t.Errorf("render 2 MB mất %v, muốn dưới %v", d, limit)
	}
	if !strings.Contains(page.HTML, `id="a-524287"`) {
		t.Errorf("thiếu heading cuối cùng")
	}
}

// Mẫu chậm phải bị dừng trong hạn ctx, trả ErrTooComplex chứ không treo.
func TestRenderIsolatedSlowSampleTimesOut(t *testing.T) {
	r := newTestRenderer(t)
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	t0 := time.Now()
	_, err := r.RenderIsolated(ctx, "markdown", rep("*a_ ", 2<<20), nil)
	if !errors.Is(err, ErrTooComplex) {
		t.Fatalf("lỗi %v, muốn ErrTooComplex", err)
	}
	if d := time.Since(t0); d > 3*time.Second {
		t.Errorf("dừng mất %v, muốn dưới 3 giây", d)
	}
}

// Người gọi huỷ thì trả context.Canceled, không phải ErrTooComplex.
func TestRenderIsolatedCallerCancelReturnsCanceled(t *testing.T) {
	r := newTestRenderer(t)
	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(300*time.Millisecond, cancel)
	t0 := time.Now()
	_, err := r.RenderIsolated(ctx, "markdown", rep("*a_ ", 2<<20), nil)
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("lỗi %v, muốn context.Canceled", err)
	}
	if d := time.Since(t0); d > 3*time.Second {
		t.Errorf("huỷ xong mới trả về sau %v", d)
	}
}

// Kết quả qua tiến trình con phải giống hệt render trong tiến trình chính, kể cả ảnh nhúng và cảnh báo.
func TestRenderIsolatedMatchesRenderWith(t *testing.T) {
	r := newTestRenderer(t)
	src := "---\ntitle: Báo cáo\n---\n\n# Tiêu đề\n\n![ảnh](a.png) và ![thiếu](b.png)\n\n```go\nfunc a() {}\n```\n\n- [x] xong\n"
	embed := func(key string) (string, bool) { return "data:image/png;base64,QUJD", key == "a.png" }
	want, err := r.RenderWith("markdown", src, embed)
	if err != nil {
		t.Fatal(err)
	}
	got, err := r.RenderIsolated(context.Background(), "markdown", src, embed)
	if err != nil {
		t.Fatal(err)
	}
	if got.HTML != want.HTML || got.CSP != want.CSP || got.Title != want.Title || got.Empty != want.Empty {
		t.Errorf("trang qua tiến trình con khác bản chính")
	}
	if !reflect.DeepEqual(got.Warnings, want.Warnings) || len(got.Warnings) == 0 {
		t.Errorf("cảnh báo %+v, muốn %+v", got.Warnings, want.Warnings)
	}

	plain, err := r.RenderIsolated(context.Background(), "markdown", "# Không ảnh\n", nil)
	if err != nil {
		t.Fatal(err)
	}
	if plain.Warnings == nil || len(plain.Warnings) != 0 {
		t.Errorf("không có cảnh báo thì phải là [] chứ không phải nil: %#v", plain.Warnings)
	}
}

// Thẻ void trong SVG có chữ bên trong: chữ phải còn trong trang, không lỗi 500.
func TestSVGVoidTagWithTextKeepsText(t *testing.T) {
	r := newTestRenderer(t)
	page, err := r.RenderIsolated(context.Background(), "html", "<svg><link>chữ</link><source>x</source></svg>", nil)
	if err != nil {
		t.Fatalf("RenderIsolated: %v", err)
	}
	svg := findAll(parseDoc(t, page.HTML), byTag("svg"))
	if len(svg) != 1 {
		t.Fatalf("có %d svg, muốn 1", len(svg))
	}
	if text := textOf(svg[0]); !strings.Contains(text, "chữ") || !strings.Contains(text, "x") {
		t.Errorf("chữ trong svg còn %q", text)
	}
}

// HTML lồng 600 cấp bị từ chối bằng ErrTooDeep; 500 cấp vẫn render được.
func TestHTMLNestingLimit(t *testing.T) {
	r := newTestRenderer(t)
	deep := func(n int) string { return strings.Repeat("<div>", n) + "x" }
	if _, err := r.RenderIsolated(context.Background(), "html", deep(600), nil); !errors.Is(err, ErrTooDeep) {
		t.Errorf("600 cấp: lỗi %v, muốn ErrTooDeep", err)
	}
	if _, err := r.RenderIsolated(context.Background(), "html", deep(500), nil); err != nil {
		t.Errorf("500 cấp: %v", err)
	}
}

// Danh sách lồng 40 cấp vẫn đọc được đủ mọi mục.
func TestDeepMarkdownListStillReadable(t *testing.T) {
	r := newTestRenderer(t)
	var b strings.Builder
	for i := 0; i < 40; i++ {
		b.WriteString(strings.Repeat("  ", i) + "- mục sâu " + strings.Repeat("x", i%3) + "\n")
	}
	b.WriteString(strings.Repeat("  ", 40) + "- mục cuối cùng\n")
	page, err := r.RenderIsolated(context.Background(), "markdown", b.String(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if n := len(findAll(parseDoc(t, page.HTML), byTag("li"))); n != 41 {
		t.Errorf("có %d mục <li>, muốn 41", n)
	}
	if !strings.Contains(page.HTML, "mục cuối cùng") {
		t.Errorf("mục sâu nhất bị mất")
	}
}

// Sau 256 KB code cộng dồn, khối sau không được tô màu nhưng chữ vẫn đủ.
func TestCodeHighlightStopsAfter256KB(t *testing.T) {
	r := newTestRenderer(t)
	src := "```go\nfunc a() {}\n```\n\n" +
		"```go\n" + strings.Repeat("x := 1 // đoạn dài để vượt giới hạn\n", 300<<10/40) + "```\n\n" +
		"```go\nfunc KHỐI_SAU() {}\n```\n"
	page, err := r.RenderIsolated(context.Background(), "markdown", src, nil)
	if err != nil {
		t.Fatal(err)
	}
	pres := findAll(parseDoc(t, page.HTML), byTag("pre"))
	var first, last *html.Node
	for _, p := range pres {
		switch text := textOf(p); {
		case strings.Contains(text, "func a"):
			first = p
		case strings.Contains(text, "KHỐI_SAU"):
			last = p
		}
	}
	if first == nil || last == nil {
		t.Fatalf("thiếu khối code: %d khối", len(pres))
	}
	if len(findAll(first, byTag("span"))) == 0 {
		t.Errorf("khối đầu chưa được tô màu")
	}
	if n := len(findAll(last, byTag("span"))); n != 0 {
		t.Errorf("khối sau 256 KB vẫn được tô màu (%d span)", n)
	}
	if !strings.Contains(textOf(last), "func KHỐI_SAU() {}") {
		t.Errorf("khối sau mất chữ: %q", textOf(last))
	}
}
