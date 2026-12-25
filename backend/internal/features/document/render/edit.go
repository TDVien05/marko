package render

import (
	"crypto/rand"
	"fmt"
	"strings"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// FormatHTMLEdit là bản HTML để sửa tại chỗ: khối chữ sửa được mang data-marko-e="đầu:cuối", vị trí nội dung của nó
// trong file gốc tính theo đơn vị UTF-16 (chỉ số chuỗi của JavaScript). Script của file không chạy, xem CSP.
const FormatHTMLEdit = "html-edit"

const editAttr = "data-marko-e"

// region là nội dung một khối chỉ có chữ và định dạng đơn giản. text và tags để đối chiếu với cây sau khi parse.
type region struct{ tagEnd, start, end, text, tags int }

var (
	inlineTags = atoms(atom.B, atom.Strong, atom.I, atom.Em, atom.Code, atom.Br, atom.A, atom.U, atom.S)
	editBlocks = atoms(atom.P, atom.H1, atom.H2, atom.H3, atom.H4, atom.H5, atom.H6, atom.Li, atom.Td, atom.Th, atom.Div,
		atom.Dt, atom.Dd, atom.Blockquote, atom.Figcaption, atom.Caption, atom.Summary, atom.Pre, atom.Section,
		atom.Footer, atom.Header, atom.Article, atom.Span, atom.Label)
	optionalEnd = atoms(atom.P, atom.Li, atom.Td, atom.Th, atom.Dt, atom.Dd) // được phép thiếu thẻ đóng
	hiddenTags  = atoms(atom.Script, atom.Style, atom.Title, atom.Textarea, atom.Template, atom.Noscript, atom.Svg, atom.Math)
)

func atoms(as ...atom.Atom) map[atom.Atom]bool {
	m := make(map[atom.Atom]bool, len(as))
	for _, a := range as {
		m[a] = true
	}
	return m
}

func simpleInline(t html.Token) bool {
	return inlineTags[t.DataAtom] && (len(t.Attr) == 0 || t.DataAtom == atom.A && len(t.Attr) == 1 && t.Attr[0].Key == "href")
}

// closesImplicitly: thẻ mở next có tự đóng khối cur (đang thiếu thẻ đóng) không. Trả lời sai chỉ làm khối bị khoá.
func closesImplicitly(cur, next atom.Atom) bool {
	cell := cur == atom.Td || cur == atom.Th
	switch {
	case !optionalEnd[cur]:
		return false
	case cell:
		return next == atom.Td || next == atom.Th || next == atom.Tr
	case cur == atom.P:
		return editBlocks[next] && next != atom.Span && next != atom.Label
	case cur == atom.Dt || cur == atom.Dd:
		return next == atom.Dt || next == atom.Dd
	}
	return next == cur
}

func editRegions(src string) []region {
	var (
		out    []region
		cur    *region
		tag    atom.Atom
		open   []atom.Atom // thẻ định dạng chưa đóng trong khối hiện tại
		hidden int
		pos    int
		z      = html.NewTokenizer(strings.NewReader(src))
	)
	finish := func(end int) {
		if cur.text > 0 && len(open) == 0 {
			cur.end = end
			out = append(out, *cur)
		}
		cur = nil
	}
	for tt := z.Next(); tt != html.ErrorToken; tt = z.Next() {
		start := pos
		pos += len(z.Raw())
		t := z.Token()
		switch tt {
		case html.TextToken:
			if cur != nil {
				cur.text += len(t.Data)
			}
		case html.CommentToken:
			cur = nil
		case html.StartTagToken, html.SelfClosingTagToken:
			if hiddenTags[t.DataAtom] && tt == html.StartTagToken {
				hidden++
			}
			if cur != nil {
				if simpleInline(t) {
					cur.tags++
					if t.DataAtom != atom.Br {
						open = append(open, t.DataAtom)
					}
					continue
				}
				if closesImplicitly(tag, t.DataAtom) {
					finish(start)
				}
				cur = nil
			}
			if editBlocks[t.DataAtom] && hidden == 0 && tt == html.StartTagToken {
				cur, tag, open = &region{tagEnd: start + 1 + len(t.Data), start: pos}, t.DataAtom, nil
				if tag == atom.Pre && strings.HasPrefix(src[pos:], "\n") { // trình duyệt bỏ dấu xuống dòng ngay sau <pre>
					cur.start++
					cur.text--
				}
			}
		case html.EndTagToken:
			if hiddenTags[t.DataAtom] && hidden > 0 {
				hidden--
			}
			switch {
			case cur == nil:
			case len(open) > 0 && open[len(open)-1] == t.DataAtom:
				open = open[:len(open)-1]
			case t.DataAtom == tag || optionalEnd[tag] && !inlineTags[t.DataAtom]:
				finish(start)
			default:
				cur = nil
			}
		}
	}
	return out
}

func utf16Len(s string) (n int) {
	for _, r := range s {
		n++
		if r > 0xffff {
			n++
		}
	}
	return
}

// renderHTMLEdit gắn vị trí vào từng khối sửa được rồi render như HTML thường.
func (r *Renderer) renderHTMLEdit(src string, embed Embed) (Page, error) {
	regions := editRegions(src)
	var b strings.Builder
	nonce := rand.Text() // để phân biệt với data-marko-e có sẵn trong file
	last, at, units := 0, 0, 0
	offset := func(to int) int {
		units += utf16Len(src[at:to])
		at = to
		return units
	}
	spans := make([]string, len(regions))
	for i, g := range regions {
		b.WriteString(src[last:g.tagEnd])
		fmt.Fprintf(&b, ` %s="%s%d"`, editAttr, nonce, i)
		last = g.tagEnd
		from := offset(g.start)
		spans[i] = fmt.Sprintf("%d:%d", from, offset(g.end))
	}
	b.WriteString(src[last:])
	var stamped []string
	page, err := r.renderTree(b.String(), embed, func(n *html.Node) {
		for i := 0; i < len(n.Attr); i++ {
			if n.Attr[i].Key != editAttr {
				continue
			}
			var id int
			raw, ours := strings.CutPrefix(n.Attr[i].Val, nonce)
			if ours {
				_, err := fmt.Sscanf(raw, "%d", &id)
				ours = err == nil && id < len(regions) && matches(n, regions[id])
			}
			if ours {
				n.Attr[i].Val = spans[id]
				stamped = append(stamped, spans[id])
			} else {
				n.Attr = append(n.Attr[:i:i], n.Attr[i+1:]...)
				i--
			}
		}
	})
	page.CSP = r.CSP(FormatHTMLEdit)
	page.Regions = stamped
	return page, err
}

// matches: nội dung của phần tử trong cây có đúng là đoạn đã quét không. Thẻ đóng sai thứ tự hay chữ bị chuyển ra khỏi
// bảng làm hai bên khác nhau; khối đó phải khoá, nếu không sửa sẽ ghi đè nhầm chỗ.
func matches(n *html.Node, g region) bool {
	text, tags := 0, -1 // không tính chính n
	walk(n, func(c *html.Node) {
		switch c.Type {
		case html.TextNode:
			text += len(c.Data)
		case html.ElementNode:
			tags++
		default:
			tags = 1 << 30
		}
	})
	return text == g.text && tags == g.tags
}
