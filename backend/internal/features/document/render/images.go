package render

import (
	"net/url"
	"path"
	"strings"

	"golang.org/x/net/html"
	"golang.org/x/text/unicode/norm"
)

// MaxEmbedBytes giới hạn tổng URI ảnh nhúng vào một trang, tính theo từng lần xuất hiện.
const MaxEmbedBytes = 10 << 20

// Embed trả URI nhúng cho ảnh theo khoá (tên file cuối, chữ thường). ok=false: thiếu; uri="": có nhưng không nhúng.
type Embed func(key string) (uri string, ok bool)

// imageKey trả tên hiển thị, khoá (tên file cuối, chữ thường) và đường dẫn đầy đủ (chữ thường) của src.
func imageKey(src string) (name, key, full string) {
	if i := strings.IndexAny(src, "?#"); i >= 0 {
		src = src[:i]
	}
	src = strings.TrimSpace(src)
	if u, err := url.PathUnescape(src); err == nil {
		src = u
	}
	p := strings.TrimLeft(path.Clean(strings.ReplaceAll(src, `\`, "/")), "/")
	p = norm.NFC.String(p)
	name = path.Base(p)
	return name, strings.ToLower(name), strings.ToLower(p)
}

type imgRef struct {
	name, path string
	dup        bool
}

// images gom các ảnh tương đối của một tài liệu: mỗi khoá một lần, đánh dấu khoá có nhiều đường dẫn.
type images struct {
	keys []string // theo thứ tự xuất hiện
	ref  map[string]*imgRef
}

func newImages() *images { return &images{ref: map[string]*imgRef{}} }

func (m *images) add(src string) {
	name, key, full := imageKey(src)
	if r := m.ref[key]; r == nil {
		m.ref[key] = &imgRef{name: name, path: full}
		m.keys = append(m.keys, key)
	} else if r.path != full {
		r.dup = true
	}
}

// resolve gọi embed một lần cho mỗi khoá không trùng; embed nil thì mọi ảnh đều thiếu.
func (m *images) resolve(embed Embed) (uris map[string]string, missing, dup []string) {
	uris = map[string]string{}
	for _, k := range m.keys {
		r := m.ref[k]
		if r.dup {
			dup = append(dup, r.name)
			continue
		}
		uri, ok := "", false
		if embed != nil {
			uri, ok = embed(k)
		}
		if !ok {
			missing = append(missing, r.name)
		} else if uri != "" {
			uris[k] = uri
		}
	}
	return
}

// embedAttrs đổi src sang URI nhúng và bỏ srcset, sizes (nếu không trình duyệt ưu tiên srcset). key là khoá ảnh. ok=false: giữ nguyên.
func embedAttrs(attrs []html.Attribute, uris map[string]string, left *int) (out []html.Attribute, key string, ok bool) {
	uri := ""
	for _, a := range attrs {
		if a.Key == "src" && isRelative(a.Val) {
			_, key, _ = imageKey(a.Val)
			uri = uris[key]
		}
	}
	if uri == "" || len(uri) > *left {
		return nil, "", false
	}
	*left -= len(uri)
	for _, a := range attrs {
		switch a.Key {
		case "srcset", "sizes":
			continue
		case "src":
			a.Val = uri
		}
		out = append(out, a)
	}
	return out, key, true
}

// embedMarkdown viết lại các thẻ <img> của HTML đã sanitize; mọi token khác giữ nguyên từng byte.
func embedMarkdown(clean string, uris map[string]string) string {
	if len(uris) == 0 {
		return clean
	}
	left := MaxEmbedBytes
	var b strings.Builder
	z := html.NewTokenizer(strings.NewReader(clean))
	for {
		tt := z.Next()
		if tt == html.ErrorToken {
			return b.String()
		}
		raw := string(z.Raw()) // sao chép trước khi gọi Token
		if tt == html.StartTagToken || tt == html.SelfClosingTagToken {
			if t := z.Token(); t.Data == "img" {
				if attrs, key, ok := embedAttrs(t.Attr, uris, &left); ok {
					b.WriteString("<img")
					for _, a := range attrs {
						v := a.Val
						if a.Key != "src" { // URI nhúng chỉ có base64 và loại ảnh
							v = html.EscapeString(v)
						}
						b.WriteString(" " + a.Key + `="` + v + `"`)
					}
					// Khoá cho trình sửa; sanitizer không cho data-* nên file không giả được.
					b.WriteString(` data-marko-img="` + html.EscapeString(key) + `"`)
					if tt == html.SelfClosingTagToken {
						b.WriteString("/")
					}
					b.WriteString(">")
					continue
				}
			}
		}
		b.WriteString(raw)
	}
}
