package render

import (
	"bytes"
	"fmt"
	"regexp"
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
type idGen struct{ used map[string]bool }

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

func (g *idGen) Generate(value []byte, _ ast.NodeKind) []byte {
	base := slug(string(value))
	if strings.Trim(base, "-") == "" {
		base = "section"
	}
	id := base
	for n := 1; g.used[id]; n++ {
		id = fmt.Sprintf("%s-%d", base, n)
	}
	g.used[id] = true
	return []byte(id)
}

func (g *idGen) Put(value []byte) { g.used[string(value)] = true }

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

func fragment(s string) []*html.Node {
	nodes, _ := html.ParseFragment(strings.NewReader(s), &html.Node{Type: html.ElementNode, Data: "body", DataAtom: atom.Body})
	return nodes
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
	ctx := parser.NewContext(parser.WithIDs(&idGen{used: map[string]bool{}}))
	var buf bytes.Buffer
	if err := md.Convert([]byte(body), &buf, parser.WithContext(ctx)); err != nil {
		return Page{}, err
	}
	raw := buf.String()

	scripts := 0
	for _, n := range fragment(raw) {
		walk(n, func(n *html.Node) {
			if n.Type == html.ElementNode && n.DataAtom == atom.Script {
				scripts++
			}
		})
	}

	clean := policy.Sanitize(raw)
	imgs, hasContent := newImages(), false
	h1 := ""
	for _, n := range fragment(clean) {
		walk(n, func(n *html.Node) {
			switch {
			case n.Type == html.TextNode && strings.TrimSpace(n.Data) != "":
				hasContent = true
			case n.Type == html.ElementNode && n.DataAtom == atom.Img:
				hasContent = true
				if v, _ := attr(n, "src"); isRelative(v) {
					imgs.add(v)
				}
			case n.Type == html.ElementNode && n.DataAtom == atom.H1 && h1 == "":
				h1 = textOf(n)
			}
		})
	}
	title := fmTitle
	if title == "" {
		title = h1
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
