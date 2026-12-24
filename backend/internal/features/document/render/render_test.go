package render

import (
	"crypto/sha256"
	"encoding/base64"
	"reflect"
	"sort"
	"strings"
	"testing"
	"unicode"

	"golang.org/x/net/html"

	"marko/internal/features/document/viewer"
)

const testOrigin = "http://localhost:5173"

func newTestRenderer(t *testing.T) *Renderer {
	t.Helper()
	r, err := New(viewer.Script, ThemeCSS, testOrigin)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func parseDoc(t *testing.T, s string) *html.Node {
	t.Helper()
	doc, err := html.Parse(strings.NewReader(s))
	if err != nil {
		t.Fatal(err)
	}
	return doc
}

func findAll(n *html.Node, pred func(*html.Node) bool) []*html.Node {
	var out []*html.Node
	walk(n, func(c *html.Node) {
		if c.Type == html.ElementNode && pred(c) {
			out = append(out, c)
		}
	})
	return out
}

func byTag(name string) func(*html.Node) bool {
	return func(n *html.Node) bool { return n.Data == name }
}

func isViewer(n *html.Node) bool {
	_, ok := attr(n, "data-marko-ui")
	return ok
}

// unsafeURL báo giá trị có thể chạy script (sau khi bỏ khoảng trắng và ký tự điều khiển, hạ chữ thường).
func unsafeURL(v string) bool {
	n := strings.Map(func(r rune) rune {
		if r <= 0x20 || r == 0x7f {
			return -1
		}
		return unicode.ToLower(r)
	}, v)
	if strings.HasPrefix(n, "javascript:") || strings.HasPrefix(n, "vbscript:") {
		return true
	}
	return strings.HasPrefix(n, "data:") && !strings.HasPrefix(n, "data:image/")
}

// checkNeutralised kiểm tra cây DOM: không có script hay style ngoài viewer, không có thẻ nguy hiểm,
// không có thuộc tính sự kiện, không có URL chạy được.
func checkNeutralised(t *testing.T, page string) {
	t.Helper()
	for _, n := range findAll(parseDoc(t, page), func(*html.Node) bool { return true }) {
		switch n.Data {
		case "script", "style":
			if !isViewer(n) {
				t.Errorf("<%s> không phải của viewer còn trong output", n.Data)
			}
		case "iframe", "form", "base", "svg", "object", "embed", "frame", "frameset", "applet", "link":
			t.Errorf("thẻ nguy hiểm <%s> còn trong output", n.Data)
		case "meta":
			if _, ok := attr(n, "http-equiv"); ok {
				t.Errorf("meta http-equiv còn trong output")
			}
		}
		for _, a := range n.Attr {
			key := strings.ToLower(a.Key)
			if strings.HasPrefix(key, "on") {
				t.Errorf("<%s> có thuộc tính sự kiện %s", n.Data, a.Key)
			}
			switch key {
			case "href", "src", "action", "formaction", "xlink:href", "data", "poster":
				if unsafeURL(a.Val) {
					t.Errorf("<%s %s=%q> có URL chạy được", n.Data, a.Key, a.Val)
				}
			}
		}
	}
}

var markdownAttacks = []string{
	`<script>alert(1)</script>`,
	`<img src=x onerror=alert(1)>`,
	`[bấm](javascript:alert(1))`,
	`<a href="JaVaScRiPt:alert(1)">x</a>`,
	`<a href=" javascript:alert(1)">x</a>`,
	`<a href="jav&#x09;ascript:alert(1)">x</a>`,
	`<a href="&#106;avascript:alert(1)">x</a>`,
	`<svg onload=alert(1)><script>alert(2)</script></svg>`,
	`<svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg>`,
	`<iframe src="https://evil.example/"></iframe>`,
	`<form action="https://evil.example/"><input name=p></form>`,
	`<base href="https://evil.example/">`,
	`<style>body{background:url(https://evil.example/)}</style>`,
	`<a href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">x</a>`,
	`<meta http-equiv="refresh" content="0;url=https://evil.example/">`,
	`<object data="data:text/html,x"></object>`,
	`<embed src="https://evil.example/x.swf">`,
	`<div onmouseover="alert(1)">x</div>`,
	"chữ bình thường\n\n<script>alert(1)</script>\n\n[ok](https://example.com)",
}

func TestMarkdownAttackSetIsNeutralised(t *testing.T) {
	r := newTestRenderer(t)
	for _, src := range markdownAttacks {
		page, err := r.Render("markdown", src)
		if err != nil {
			t.Fatal(err)
		}
		t.Run(src, func(t *testing.T) { checkNeutralised(t, page.HTML) })
	}
}

func TestMarkdownGFMFeatures(t *testing.T) {
	r := newTestRenderer(t)
	src := "| trái | phải |\n|:--|--:|\n| 1 | 2 |\n\n- [x] xong\n- [ ] chưa\n\n~~gạch~~\n\nhttps://example.com/đường\n\nChữ[^1]\n\n[^1]: chú thích\n"
	page, err := r.Render("markdown", src)
	if err != nil {
		t.Fatal(err)
	}
	doc := parseDoc(t, page.HTML)
	if n := len(findAll(doc, byTag("th"))); n != 2 {
		t.Errorf("bảng có %d th, muốn 2", n)
	}
	if n := len(findAll(doc, byTag("td"))); n != 2 {
		t.Errorf("bảng có %d td, muốn 2", n)
	}
	boxes := findAll(doc, byTag("input"))
	if len(boxes) != 2 {
		t.Fatalf("checklist có %d ô, muốn 2", len(boxes))
	}
	if _, checked := attr(boxes[0], "checked"); !checked {
		t.Errorf("ô [x] không được đánh dấu")
	}
	if _, checked := attr(boxes[1], "checked"); checked {
		t.Errorf("ô [ ] bị đánh dấu")
	}
	if _, disabled := attr(boxes[0], "disabled"); !disabled {
		t.Errorf("checklist phải chỉ đọc (disabled)")
	}
	if len(findAll(doc, byTag("del"))) != 1 {
		t.Errorf("thiếu gạch ngang <del>")
	}
	// goldmark mã hoá URL (đường -> %C4%91...), nên chỉ so tiền tố.
	if links := findAll(doc, byTag("a")); !hasHrefPrefix(links, "https://example.com/") {
		t.Errorf("autolink không thành link")
	}
	if !hasHref(findAll(doc, byTag("a")), "#fn:1") {
		t.Errorf("footnote không có link #fn:1")
	}
	if len(findAll(doc, func(n *html.Node) bool { c, _ := attr(n, "class"); return c == "footnotes" })) != 1 {
		t.Errorf("thiếu khối footnotes")
	}
}

func hasHrefPrefix(links []*html.Node, prefix string) bool {
	for _, a := range links {
		if v, _ := attr(a, "href"); strings.HasPrefix(v, prefix) {
			return true
		}
	}
	return false
}

func hasHref(links []*html.Node, want string) bool {
	for _, a := range links {
		if v, _ := attr(a, "href"); v == want {
			return true
		}
	}
	return false
}

func TestMarkdownHeadingIDs(t *testing.T) {
	r := newTestRenderer(t)
	page, err := r.Render("markdown", "# Tiêu đề Việt Nam\n\n## Mục\n\n## Mục\n\n## Mục\n\n### Hello, world!\n")
	if err != nil {
		t.Fatal(err)
	}
	var ids []string
	for _, h := range findAll(parseDoc(t, page.HTML), func(n *html.Node) bool {
		return n.Data == "h1" || n.Data == "h2" || n.Data == "h3"
	}) {
		id, _ := attr(h, "id")
		ids = append(ids, id)
	}
	want := []string{"tiêu-đề-việt-nam", "mục", "mục-1", "mục-2", "hello-world"}
	if !reflect.DeepEqual(ids, want) {
		t.Errorf("id heading %q, muốn %q", ids, want)
	}
	if page.Title != "Tiêu đề Việt Nam" {
		t.Errorf("tiêu đề lấy từ H1: %q", page.Title)
	}
}

func TestMarkdownFrontmatterTitleWins(t *testing.T) {
	r := newTestRenderer(t)
	page, err := r.Render("markdown", "---\ntitle: \"Khung\"\n---\n# H1\n")
	if err != nil {
		t.Fatal(err)
	}
	if page.Title != "Khung" {
		t.Errorf("tiêu đề %q, muốn Khung", page.Title)
	}
}

func TestEmptyContentIsDetected(t *testing.T) {
	r := newTestRenderer(t)
	for _, c := range []struct{ format, src string }{
		{"markdown", "   \n"},
		{"markdown", "<script>alert(1)</script>"},
		{"html", "<html><head></head><body>  </body></html>"},
	} {
		page, err := r.Render(c.format, c.src)
		if err != nil {
			t.Fatal(err)
		}
		if !page.Empty {
			t.Errorf("%s %q: không báo rỗng", c.format, c.src)
		}
	}
	page, _ := r.Render("html", "<html><body><img src=\"a.png\"></body></html>")
	if page.Empty {
		t.Errorf("HTML chỉ có ảnh bị báo rỗng")
	}
}

func TestMarkdownWarnings(t *testing.T) {
	r := newTestRenderer(t)
	page, err := r.Render("markdown", "![a](rel.png)\n\n![b](https://example.com/b.png)\n\n<script src=\"x.js\"></script>\n\nchữ")
	if err != nil {
		t.Fatal(err)
	}
	want := []Warning{{"RELATIVE_IMAGES", 1}, {"SCRIPTS_REMOVED", 1}}
	if !reflect.DeepEqual(page.Warnings, want) {
		t.Errorf("cảnh báo %+v, muốn %+v", page.Warnings, want)
	}
}

// firstElementChildOfHead: con đầu tiên của <head> (bỏ text rỗng).
func firstElementChildOfHead(t *testing.T, page string) *html.Node {
	t.Helper()
	heads := findAll(parseDoc(t, page), byTag("head"))
	if len(heads) != 1 {
		t.Fatalf("có %d head", len(heads))
	}
	for c := heads[0].FirstChild; c != nil; c = c.NextSibling {
		if c.Type == html.ElementNode {
			return c
		}
	}
	t.Fatalf("head không có phần tử nào")
	return nil
}

// Viewer luôn là con đầu tiên của head, trước mọi thẻ khác (ARCHITECTURE mục 6).
func TestViewerIsFirstChildOfHead(t *testing.T) {
	r := newTestRenderer(t)
	cases := map[string]struct{ format, src string }{
		"markdown": {"markdown", "# Có meta phía sau"},
		"html":     {"html", `<html><head><meta charset="utf-8"><title>T</title></head><body><p>x</p></body></html>`},
	}
	for name, c := range cases {
		page, err := r.Render(c.format, c.src)
		if err != nil {
			t.Fatal(err)
		}
		first := firstElementChildOfHead(t, page.HTML)
		if first.Data != "script" || !isViewer(first) {
			t.Errorf("%s: con đầu tiên của head là <%s>, muốn viewer", name, first.Data)
		}
	}
}

// Hash CSP của Markdown bằng đúng nội dung script đã chèn, và nội dung nguyên văn viewer.
func TestMarkdownCSPHashMatchesInjectedScript(t *testing.T) {
	r := newTestRenderer(t)
	page, err := r.Render("markdown", "# Hi")
	if err != nil {
		t.Fatal(err)
	}
	scripts := findAll(parseDoc(t, page.HTML), func(n *html.Node) bool { return n.Data == "script" && isViewer(n) })
	if len(scripts) != 1 || scripts[0].FirstChild == nil {
		t.Fatalf("không tìm thấy đúng một script viewer")
	}
	text := scripts[0].FirstChild.Data
	if text != viewer.Script {
		t.Errorf("script chèn vào không nguyên văn viewer.js")
	}
	sum := sha256.Sum256([]byte(text))
	want := "script-src 'sha256-" + base64.StdEncoding.EncodeToString(sum[:]) + "'"
	if !strings.Contains(page.CSP, want) {
		t.Errorf("CSP không chứa %q: %s", want, page.CSP)
	}
	if strings.Contains(strings.ToLower(viewer.Script), "</script") {
		t.Errorf("viewer.js chứa </script")
	}
}

// parseCSP đưa mỗi chỉ thị về tập token, để so sánh không phụ thuộc thứ tự.
func parseCSP(s string) map[string]string {
	out := map[string]string{}
	for _, d := range strings.Split(s, ";") {
		f := strings.Fields(d)
		if len(f) == 0 {
			continue
		}
		set := append([]string(nil), f[1:]...)
		sort.Strings(set)
		out[f[0]] = strings.Join(set, " ")
	}
	return out
}

const specCSPCommon = "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox; default-src 'none'; " +
	"style-src 'unsafe-inline' https:; font-src https: data:; connect-src 'none'; form-action 'none'; " +
	"base-uri 'none'; frame-ancestors 'self'"

func TestCSPMatchesSpec(t *testing.T) {
	r := newTestRenderer(t)
	mdPage, _ := r.Render("markdown", "# x")
	sum := sha256.Sum256([]byte(viewer.Script))
	hash := base64.StdEncoding.EncodeToString(sum[:])
	wantMD := specCSPCommon + "; script-src 'sha256-" + hash + "'; img-src https: data:"
	wantHTML := specCSPCommon + "; script-src 'unsafe-inline' 'unsafe-eval' https: blob:; worker-src blob:; img-src https: data: blob:; media-src https: data: blob:"

	if got := parseCSP(mdPage.CSP); !reflect.DeepEqual(got, parseCSP(wantMD)) {
		t.Errorf("CSP markdown:\n got %v\nwant %v", got, parseCSP(wantMD))
	}
	htmlPage, _ := r.Render("html", "<html><body><p>x</p></body></html>")
	if got := parseCSP(htmlPage.CSP); !reflect.DeepEqual(got, parseCSP(wantHTML)) {
		t.Errorf("CSP html:\n got %v\nwant %v", got, parseCSP(wantHTML))
	}
	for _, csp := range []string{mdPage.CSP, htmlPage.CSP} {
		sandbox := parseCSP(csp)["sandbox"]
		for _, bad := range []string{"allow-same-origin", "allow-forms", "allow-top-navigation"} {
			if strings.Contains(sandbox, bad) {
				t.Errorf("sandbox có %s", bad)
			}
		}
	}
}

// HTML giữ nguyên script và style từng byte, không sanitize.
func TestHTMLKeepsScriptsAndStylesByteForByte(t *testing.T) {
	r := newTestRenderer(t)
	style := `.a > .b { content: "</div>"; }`
	script := `var x = "a<b && c>d"; if (x) { console.log('ok'); }`
	src := "<html><head><style>" + style + "</style><script>" + script + "</script></head><body><p>chữ</p></body></html>"
	page, err := r.Render("html", src)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(page.HTML, style) {
		t.Errorf("style bị đổi: %s", page.HTML)
	}
	if !strings.Contains(page.HTML, script) {
		t.Errorf("script bị đổi: %s", page.HTML)
	}
}

// HTML bỏ base, meta refresh và meta CSP bất kể viết hoa, viết thường.
func TestHTMLDropsBaseRefreshAndCSPMeta(t *testing.T) {
	r := newTestRenderer(t)
	src := `<html><head><BASE href="https://evil.example/">` +
		`<META HTTP-EQUIV="Refresh" CONTENT="0;url=https://evil.example/">` +
		`<meta http-equiv="Content-Security-Policy" content="script-src *">` +
		`<Meta Http-Equiv="content-security-policy" content="x">` +
		`</head><body><p>chữ</p></body></html>`
	page, err := r.Render("html", src)
	if err != nil {
		t.Fatal(err)
	}
	doc := parseDoc(t, page.HTML)
	if n := len(findAll(doc, byTag("base"))); n != 0 {
		t.Errorf("còn %d base", n)
	}
	for _, m := range findAll(doc, byTag("meta")) {
		if he, ok := attr(m, "http-equiv"); ok {
			t.Errorf("còn meta http-equiv=%q", he)
		}
	}
}

// HTML không có CSS riêng: chèn theme. Có style, link stylesheet hoặc style attribute: không chèn.
func TestHTMLThemeInjection(t *testing.T) {
	r := newTestRenderer(t)
	themeCount := func(src string) int {
		page, err := r.Render("html", src)
		if err != nil {
			t.Fatal(err)
		}
		return len(findAll(parseDoc(t, page.HTML), func(n *html.Node) bool { return n.Data == "style" && isViewer(n) }))
	}
	if n := themeCount("<html><body><p>x</p></body></html>"); n != 1 {
		t.Errorf("HTML không có CSS: %d theme, muốn 1", n)
	}
	if n := themeCount(`<html><head><link rel="stylesheet" href="https://cdn.example/a.css"></head><body></body></html>`); n != 0 {
		t.Errorf("HTML có link stylesheet: %d theme, muốn 0", n)
	}
	if n := themeCount(`<html><body><p style="color:red">x</p></body></html>`); n != 0 {
		t.Errorf("HTML có style attribute: %d theme, muốn 0", n)
	}
}

func TestNewRejectsViewerWithScriptClose(t *testing.T) {
	if _, err := New("var a = 1;</SCRIPT>", "", testOrigin); err == nil {
		t.Errorf("New chấp nhận viewer chứa </script")
	}
}
