package render

import (
	"context"
	"fmt"
	"regexp"
	"strings"
	"testing"
	"time"
	"unicode/utf16"
)

var stamp = regexp.MustCompile(`<(\w+) data-marko-e="(\d+):(\d+)"`)

// editable trả nội dung nguồn của từng khối sửa được, cắt bằng vị trí UTF-16 như client làm.
func editable(t *testing.T, src string) []string {
	t.Helper()
	r, err := New("viewer()", "", "http://app")
	if err != nil {
		t.Fatal(err)
	}
	page, err := r.RenderWith(FormatHTMLEdit, src, nil)
	if err != nil {
		t.Fatal(err)
	}
	u := utf16.Encode([]rune(src))
	out := []string{}
	for _, m := range stamp.FindAllStringSubmatch(page.HTML, -1) {
		var a, b int
		_, _ = fmt.Sscan(m[2]+" "+m[3], &a, &b)
		out = append(out, m[1]+"="+string(utf16.Decode(u[a:b])))
	}
	if n := strings.Count(page.HTML, "data-marko-e="); n != len(out) {
		t.Errorf("%d thuộc tính nhưng %d vị trí hợp lệ:\n%s", n, len(out), page.HTML)
	}
	return out
}

func TestEditRegions(t *testing.T) {
	for _, c := range []struct {
		name, src string
		want      []string
	}{
		{"vị trí UTF-16 sau emoji và tiếng Việt", `<h1 class="x">Tiêu đề 🚀</h1><p>Chữ <b>đậm</b> &amp; <a href="/x">link</a></p>`,
			[]string{"h1=Tiêu đề 🚀", `p=Chữ <b>đậm</b> &amp; <a href="/x">link</a>`}},
		{"thiếu thẻ đóng", "<ul><li>một<li>hai</ul><p>ba<p>bốn</p><table><tr><td>a<td>b</table>",
			[]string{"li=một", "li=hai", "p=ba", "p=bốn", "td=a", "td=b"}},
		{"pre bỏ dòng trống đầu", "<pre>\n\na\n b</pre>", []string{"pre=\na\n b"}},
		{"khoá khối có thẻ hoặc thuộc tính lạ", `<p>a <img src="data:,"></p><p>b <b class="x">c</b></p><p>d<!--e--></p><div><p>f</p></div>`,
			[]string{"p=f"}},
		{"bỏ qua script, style, svg, template", `<style>p{}</style><script>"<p>a</p>"</script><svg><text>b</text></svg><template><p>c</p></template><svg/><p>d</p>`,
			[]string{"p=d"}},
		{"thẻ đóng sai thứ tự", `<p>a <b>b</p><p>c</p><p>d <i>e</b></i></p>`, []string{}},
		{"chữ bị chuyển khỏi bảng", `<table><p>a</p><tr><td>b</td></tr></table>`, []string{"p=a", "td=b"}},
		{"thuộc tính giả trong file", `<p data-marko-e="0:9">a</p><img data-marko-e="0:9" src="data:,">`, []string{"p=a"}},
	} {
		t.Run(c.name, func(t *testing.T) {
			if got := editable(t, c.src); strings.Join(got, "|") != strings.Join(c.want, "|") {
				t.Errorf("khối sửa được:\n%q\nmuốn\n%q", got, c.want)
			}
		})
	}
}

func TestEditPageRunsOnlyMarkoScript(t *testing.T) {
	r, err := New("viewer()", "", "http://app")
	if err != nil {
		t.Fatal(err)
	}
	page, err := r.RenderIsolated(context.Background(), FormatHTMLEdit, `<p onclick="x()">a</p><script>x()</script>`, nil)
	if err != nil {
		t.Fatal(err)
	}
	csp := page.CSP
	if !strings.Contains(csp, "script-src 'sha256-") || strings.Contains(csp, "script-src 'unsafe") || strings.Contains(csp, "unsafe-eval") || strings.Contains(csp, "blob:; worker") {
		t.Errorf("CSP bản sửa cho chạy script của file: %s", csp)
	}
	if !strings.Contains(csp, "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox;") {
		t.Errorf("sandbox bị đổi: %s", csp)
	}
}

func TestEditTwoMBWithinUploadLimit(t *testing.T) {
	r, err := New("viewer()", "", "http://app")
	if err != nil {
		t.Fatal(err)
	}
	src := strings.Repeat("<p>a", 2<<20/4)
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second+time.Duration(len(src))*6*time.Microsecond)
	defer cancel()
	if _, err := r.RenderIsolated(ctx, FormatHTMLEdit, src, nil); err != nil {
		t.Fatal(err)
	}
}

func TestEditRegionsListAndMarker(t *testing.T) {
	r, err := New("viewer()", "", "http://app")
	if err != nil {
		t.Fatal(err)
	}
	src := `<h1>a</h1><p data-marko-e="0:1">b <i class="x">c</i></p><p>d</p>`
	page, err := r.RenderWith(FormatHTMLEdit, src, nil)
	if err != nil {
		t.Fatal(err)
	}
	var stamped []string
	for _, m := range stamp.FindAllStringSubmatch(page.HTML, -1) {
		stamped = append(stamped, m[2]+":"+m[3])
	}
	if len(stamped) != 2 || strings.Join(stamped, ",") != strings.Join(page.Regions, ",") {
		t.Errorf("Regions %v không khớp vị trí đã gắn %v", page.Regions, stamped)
	}
	if !strings.Contains(page.HTML, "data-marko-edit") {
		t.Error("bản sửa thiếu data-marko-edit")
	}
	for _, f := range []string{"html", "markdown"} {
		p, err := r.RenderWith(f, src, nil)
		if err != nil {
			t.Fatal(err)
		}
		if strings.Contains(p.HTML, "data-marko-edit") || len(p.Regions) != 0 {
			t.Errorf("%s không được mang data-marko-edit hay Regions", f)
		}
	}
}
