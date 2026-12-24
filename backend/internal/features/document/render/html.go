package render

import (
	"bytes"
	"strings"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// renderHTML KHÔNG sanitize: chỉ bỏ <base>, <meta http-equiv=refresh> và meta CSP, rồi chèn
// viewer làm con đầu tiên của <head>. Các nội dung khác (script, style) giữ nguyên.
func (r *Renderer) renderHTML(src string, embed Embed) (Page, error) {
	doc, err := html.Parse(strings.NewReader(src))
	if err != nil {
		return Page{}, err
	}
	var (
		remove            []*html.Node
		head              *html.Node
		title, h1         string
		hasText, hasMedia bool
		relAsset          int
		imgs              = newImages()
		imgNodes          []*html.Node // <img> có src tương đối
		ownStyle          bool         // đã có CSS riêng hoặc script ngoài: không chèn theme
		haveTitle, haveH1 bool
		skipText          = func(n *html.Node) bool { // text không hiển thị
			for p := n.Parent; p != nil; p = p.Parent {
				if p.Type == html.ElementNode {
					switch p.DataAtom {
					case atom.Script, atom.Style, atom.Title, atom.Noscript, atom.Template, atom.Head:
						return true
					}
				}
			}
			return false
		}
	)
	walk(doc, func(n *html.Node) {
		if n.Type == html.TextNode {
			if strings.TrimSpace(n.Data) != "" && !skipText(n) {
				hasText = true
			}
			return
		}
		if n.Type != html.ElementNode {
			return
		}
		for _, a := range n.Attr {
			if a.Key == "style" {
				ownStyle = true
			}
		}
		switch n.DataAtom {
		case atom.Head:
			if head == nil {
				head = n
			}
		case atom.Base:
			remove = append(remove, n)
		case atom.Meta:
			he, _ := attr(n, "http-equiv")
			switch strings.ToLower(strings.TrimSpace(he)) {
			case "refresh", "content-security-policy", "content-security-policy-report-only", "x-content-security-policy":
				remove = append(remove, n)
			}
		case atom.Title:
			if !haveTitle {
				haveTitle, title = true, textOf(n)
			}
		case atom.H1:
			if !haveH1 {
				haveH1, h1 = true, textOf(n)
			}
		case atom.Style:
			ownStyle = true
		case atom.Link:
			rel, _ := attr(n, "rel")
			if strings.Contains(" "+strings.ToLower(rel)+" ", " stylesheet ") {
				ownStyle = true
				if v, _ := attr(n, "href"); isRelative(v) {
					relAsset++
				}
			}
		case atom.Script:
			hasMedia = true
			if v, ok := attr(n, "src"); ok {
				ownStyle = true
				if isRelative(v) {
					relAsset++
				}
			}
		case atom.Img:
			hasMedia = true
			if v, _ := attr(n, "src"); isRelative(v) {
				imgs.add(v)
				imgNodes = append(imgNodes, n)
			}
		case atom.Svg, atom.Canvas, atom.Video, atom.Audio, atom.Iframe, atom.Picture, atom.Object, atom.Embed:
			hasMedia = true
		}
	})
	for _, n := range remove {
		n.Parent.RemoveChild(n)
	}
	uris, missing, dup := imgs.resolve(embed)
	left := MaxEmbedBytes
	for _, n := range imgNodes {
		if attrs, ok := embedAttrs(n.Attr, uris, &left); ok {
			n.Attr = attrs
		}
	}
	if head == nil { // html.Parse luôn tạo head; phòng hờ
		head = &html.Node{Type: html.ElementNode, DataAtom: atom.Head, Data: "head"}
		doc.AppendChild(head)
	}

	script := &html.Node{Type: html.ElementNode, DataAtom: atom.Script, Data: "script", Attr: []html.Attribute{
		{Key: "data-marko-ui"}, {Key: "data-app-origin", Val: r.origin},
	}}
	script.AppendChild(&html.Node{Type: html.TextNode, Data: r.viewer})
	head.InsertBefore(script, head.FirstChild)
	if !ownStyle {
		style := &html.Node{Type: html.ElementNode, DataAtom: atom.Style, Data: "style", Attr: []html.Attribute{{Key: "data-marko-ui"}}}
		style.AppendChild(&html.Node{Type: html.TextNode, Data: r.theme})
		head.InsertBefore(style, script.NextSibling)
	}

	var buf bytes.Buffer
	if err := html.Render(&buf, doc); err != nil {
		return Page{}, err
	}
	if title == "" {
		title = h1
	}
	return Page{HTML: buf.String(), CSP: r.CSP("html"), Title: title, Warnings: warnings(missing, dup, relAsset, 0), Empty: !hasText && !hasMedia}, nil
}
