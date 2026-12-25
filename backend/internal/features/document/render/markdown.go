package render

import (
	"bytes"
	"regexp"
	"strconv"
	"strings"
	"unicode"

	chromahtml "github.com/alecthomas/chroma/v2/formatters/html"
	"github.com/microcosm-cc/bluemonday"
	"github.com/yuin/goldmark"
	highlighting "github.com/yuin/goldmark-highlighting/v2"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/extension"
	"github.com/yuin/goldmark/parser"
	ghtml "github.com/yuin/goldmark/renderer/html"
	"github.com/yuin/goldmark/text"
	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

var md = goldmark.New(
	goldmark.WithExtensions(
		extension.GFM,
		extension.Footnote,
		highlighting.NewHighlighting(highlighting.WithFormatOptions(chromahtml.WithClasses(true))),
	),
	goldmark.WithParserOptions(parser.WithAutoHeadingID()),
	goldmark.WithRendererOptions(ghtml.WithUnsafe()), // raw HTML được giữ rồi sanitize bên dưới
)

var (
	classRe = regexp.MustCompile(`^[\p{L}\p{N} _:-]{1,200}$`)
	idRe    = regexp.MustCompile(`^[\p{L}\p{N}_:.-]{1,200}$`)
	roleRe  = regexp.MustCompile(`^doc-[a-z]+$`)
	alignRe = regexp.MustCompile(`^(left|right|center)$`)
	styleRe = regexp.MustCompile(`^text-align:\s*(left|right|center)\s*;?$`)
	policy  = newPolicy()
)

func newPolicy() *bluemonday.Policy {
	p := bluemonday.UGCPolicy()
	p.AllowAttrs("class").Matching(classRe).Globally()
	p.AllowAttrs("id").Matching(idRe).Globally()
	p.AllowAttrs("role").Matching(roleRe).OnElements("a", "div", "section", "li", "sup")
	p.AllowAttrs("type").Matching(regexp.MustCompile(`^checkbox$`)).OnElements("input")
	p.AllowAttrs("checked", "disabled").OnElements("input")
	p.AllowAttrs("align").Matching(alignRe).OnElements("th", "td")
	p.AllowAttrs("style").Matching(styleRe).OnElements("th", "td") // goldmark căn cột bằng style
	p.AllowAttrs("tabindex").Matching(regexp.MustCompile(`^0$`)).OnElements("pre")
	p.AllowElements("details", "summary", "kbd", "mark")
	p.AllowDataURIImages()
	p.RequireNoReferrerOnLinks(true)
	p.AddTargetBlankToFullyQualifiedLinks(true)
	return p
}

// idGen tạo ID heading: chữ thường, giữ chữ Unicode và số, khoảng trắng thành "-", trùng thì thêm -1, -2.
// Khoá là ID đã dùng, giá trị là hậu tố lớn nhất đã thử cho tên đó, để tên lặp nhiều lần không dò lại từ 1.
type idGen map[string]int

func slug(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(s) {
		switch {
		case unicode.IsLetter(r), unicode.IsNumber(r), unicode.IsMark(r):
			b.WriteRune(r)
		case unicode.IsSpace(r), r == '-', r == '_':
			b.WriteByte('-')
		}
	}
	return b.String()
}

func (g idGen) Generate(value []byte, _ ast.NodeKind) []byte {
	base := slug(string(value))
	if strings.Trim(base, "-") == "" {
		base = "section"
	}
	id := base
	n, dup := g[base]
	for dup {
		n++
		id = base + "-" + strconv.Itoa(n)
		_, dup = g[id]
	}
	g[id] = 0
	g[base] = n
	return []byte(id)
}

func (g idGen) Put(value []byte) {
	if _, ok := g[string(value)]; !ok {
		g[string(value)] = 0
	}
}

var yamlKey = regexp.MustCompile(`^(?:[A-Za-z_][\w.-]*|"[^"]+"|'[^']+')\s*:(?:\s|$)`)

// looksLikeYAML phân biệt frontmatter thật với nội dung nằm giữa hai đường kẻ `---`:
// dòng đầu không trống, mọi dòng không thụt lề là `key:`, `- mục` hoặc `#` ghi chú, và có ít nhất một `key:`.
func looksLikeYAML(lines []string) bool {
	if len(lines) == 0 || strings.TrimSpace(lines[0]) == "" {
		return false
	}
	keys := 0
	for _, l := range lines {
		if strings.TrimSpace(l) == "" || l[0] == ' ' || l[0] == '\t' || l[0] == '#' || l == "-" || strings.HasPrefix(l, "- ") {
			continue
		}
		if !yamlKey.MatchString(l) {
			return false
		}
		keys++
	}
	return keys > 0
}

// splitFrontmatter lấy title từ khối YAML đầu file (chỉ cần khoá title) và trả phần còn lại.
func splitFrontmatter(s string) (title, body string) {
	if !strings.HasPrefix(s, "---\n") {
		return "", s
	}
	rest := s[4:]
	pos := 0
	var lines []string
	for pos <= len(rest) {
		nl := strings.IndexByte(rest[pos:], '\n')
		line, next := rest[pos:], len(rest)+1
		if nl >= 0 {
			line, next = rest[pos:pos+nl], pos+nl+1
		}
		if line == "---" || line == "..." {
			if !looksLikeYAML(lines) {
				return "", s
			}
			for _, l := range lines {
				k, v, ok := strings.Cut(l, ":")
				if ok && strings.TrimSpace(k) == "title" {
					title = unquote(strings.TrimSpace(v))
				}
			}
			if next > len(rest) {
				return title, ""
			}
			return title, rest[next:]
		}
		lines = append(lines, line)
		pos = next
	}
	return "", s // không có dòng đóng: không phải frontmatter
}

func unquote(v string) string {
	if len(v) >= 2 && (v[0] == '"' || v[0] == '\'') && v[len(v)-1] == v[0] {
		v = v[1 : len(v)-1]
		if v != "" && strings.Contains(v, `\"`) {
			v = strings.ReplaceAll(v, `\"`, `"`)
		}
	}
	return strings.TrimSpace(v)
}

// eachToken đọc theo token, không dựng cây: nhanh, ít bộ nhớ, không vướng giới hạn 512 cấp lồng của html.Parse.
func eachToken(s string, fn func(html.Token)) {
	z := html.NewTokenizer(strings.NewReader(s))
	for z.Next() != html.ErrorToken {
		fn(z.Token())
	}
}

func textOf(n *html.Node) string {
	var b strings.Builder
	var rec func(*html.Node)
	rec = func(n *html.Node) {
		if n.Type == html.TextNode {
			b.WriteString(n.Data)
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			rec(c)
		}
	}
	rec(n)
	return strings.Join(strings.Fields(b.String()), " ")
}

func attr(n *html.Node, key string) (string, bool) {
	for _, a := range n.Attr {
		if a.Key == key {
			return a.Val, true
		}
	}
	return "", false
}

func (r *Renderer) renderMarkdown(src string, embed Embed) (Page, error) {
	fmTitle, body := splitFrontmatter(src)
	ctx := parser.NewContext(parser.WithIDs(idGen{}))
	var buf bytes.Buffer
	b := []byte(body)
	doc := md.Parser().Parse(text.NewReader(b), parser.WithContext(ctx))
	limitHighlight(doc)
	if err := md.Renderer().Render(&buf, b, doc); err != nil {
		return Page{}, err
	}
	raw := buf.String()

	scripts := 0
	if strings.Contains(strings.ToLower(raw), "<script") {
		eachToken(raw, func(t html.Token) {
			if t.DataAtom == atom.Script && t.Type != html.EndTagToken {
				scripts++
			}
		})
	}

	clean := policy.Sanitize(raw)
	imgs, hasContent := newImages(), false
	var h1 strings.Builder
	inH1 := false
	eachToken(clean, func(t html.Token) {
		switch {
		case t.Type == html.TextToken:
			hasContent = hasContent || strings.TrimSpace(t.Data) != ""
			if inH1 {
				h1.WriteString(t.Data)
			}
		case t.DataAtom == atom.Img:
			hasContent = true
			for _, a := range t.Attr {
				if a.Key == "src" && isRelative(a.Val) {
					imgs.add(a.Val)
				}
			}
		case t.DataAtom == atom.H1: // H1 đầu tiên có chữ
			inH1 = t.Type == html.StartTagToken && strings.TrimSpace(h1.String()) == ""
		}
	})
	title := fmTitle
	if title == "" {
		title = strings.Join(strings.Fields(h1.String()), " ")
	}

	uris, missing, dup := imgs.resolve(embed)
	clean = embedMarkdown(clean, uris) // sau sanitize: chỉ <img> có ảnh bị viết lại

	var page strings.Builder
	page.WriteString(`<!DOCTYPE html><html lang="vi"><head>`)
	page.WriteString(r.viewerTag())
	page.WriteString(`<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">` +
		`<style data-marko-ui>` + r.theme + `</style></head><body><main data-marko-root>`)
	page.WriteString(clean)
	page.WriteString(`</main></body></html>`)
	return Page{HTML: page.String(), CSP: r.CSP("markdown"), Title: title, Warnings: warnings(missing, dup, 0, scripts), Empty: !hasContent}, nil
}

func walk(n *html.Node, fn func(*html.Node)) {
	fn(n)
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		walk(c, fn)
	}
}

const maxHighlight = 256 << 10

// limitHighlight bỏ ngôn ngữ của các code block sau maxHighlight byte: chroma tốn khoảng 4 giây mỗi MB.
func limitHighlight(doc ast.Node) {
	left := maxHighlight
	_ = ast.Walk(doc, func(n ast.Node, entering bool) (ast.WalkStatus, error) {
		if c, ok := n.(*ast.FencedCodeBlock); ok && entering && c.Info != nil {
			for i := 0; i < c.Lines().Len() && left >= 0; i++ {
				s := c.Lines().At(i)
				left -= s.Len()
			}
			if left < 0 {
				c.Info = nil
			}
		}
		return ast.WalkContinue, nil
	})
}
