// Package render biến file Markdown/HTML đã lưu thành trang HTML cho iframe sandbox.
package render

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"html"
	"strings"

	_ "embed"
)

// RendererVersion tăng khi đổi cách render, để ETag cũ mất hiệu lực.
const RendererVersion = "3"

//go:embed theme.css
var ThemeCSS string

type Warning struct {
	Code  string   `json:"code"`
	Count int      `json:"count"`
	Names []string `json:"names,omitempty"` // chỉ hai mã ảnh: tên file cuối, tối đa 50
}

type Page struct {
	HTML     string
	CSP      string
	Title    string // rỗng nếu file không có tiêu đề
	Warnings []Warning
	Empty    bool     // không có nội dung hiển thị
	Regions  []string // bản sửa tại chỗ: vị trí "đầu:cuối" của các khối sửa được, trang cha không tin vị trí do iframe gửi
}

type Renderer struct {
	viewer     string
	theme      string
	origin     string
	scriptHash string
	salt       string
}

func New(viewerJS, themeCSS, appOrigin string) (*Renderer, error) {
	if strings.Contains(strings.ToLower(viewerJS), "</script") {
		return nil, errors.New("viewer.js không được chứa </script")
	}
	sum := sha256.Sum256([]byte(viewerJS))
	salt := sha256.Sum256([]byte(viewerJS + "\x00" + themeCSS + "\x00" + RendererVersion + "\x00" + appOrigin))
	return &Renderer{
		viewer: viewerJS, theme: themeCSS, origin: appOrigin,
		scriptHash: base64.StdEncoding.EncodeToString(sum[:]),
		salt:       hex.EncodeToString(salt[:8]),
	}, nil
}

// Salt là phần của ETag phụ thuộc viewer, theme, phiên bản renderer và APP_ORIGIN.
func (r *Renderer) Salt() string { return r.salt }

func (r *Renderer) viewerTag() string {
	return `<script data-marko-ui data-app-origin="` + html.EscapeString(r.origin) + `">` + r.viewer + `</script>`
}

const cspCommon = "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox; " +
	"default-src 'none'; style-src 'unsafe-inline' https:; font-src https: data:; " +
	"connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'"

// CSP trả về Content-Security-Policy của response render theo định dạng.
func (r *Renderer) CSP(format string) string {
	media := "img-src https: data: blob:; media-src https: data: blob:"
	switch format {
	case FormatHTMLEdit:
		return cspCommon + "; script-src 'sha256-" + r.scriptHash + "'; " + media
	case "html":
		return cspCommon + "; script-src 'unsafe-inline' 'unsafe-eval' https: blob:; worker-src blob:; " + media
	}
	return cspCommon + "; script-src 'sha256-" + r.scriptHash + "'; img-src https: data:"
}

func (r *Renderer) Render(format, content string) (Page, error) {
	return r.RenderWith(format, content, nil)
}

// RenderWith nhúng ảnh tương đối qua embed; embed nil thì không nhúng ảnh nào.
func (r *Renderer) RenderWith(format, content string, embed Embed) (Page, error) {
	switch format {
	case "markdown":
		return r.renderMarkdown(content, embed)
	case "html":
		return r.renderHTML(content, embed)
	case FormatHTMLEdit:
		return r.renderHTMLEdit(content, embed)
	}
	return Page{}, fmt.Errorf("format không hỗ trợ: %s", format)
}

func isRelative(u string) bool {
	u = strings.ToLower(strings.TrimSpace(u))
	if u == "" || strings.HasPrefix(u, "#") || strings.HasPrefix(u, "//") {
		return false
	}
	for _, p := range []string{"http:", "https:", "data:", "blob:", "mailto:", "about:", "javascript:"} {
		if strings.HasPrefix(u, p) {
			return false
		}
	}
	return true
}

func names(s []string) []string {
	if len(s) > 50 {
		return s[:50]
	}
	return s
}

func warnings(missing, dup []string, relAsset, scripts int) []Warning {
	out := []Warning{}
	if len(missing) > 0 {
		out = append(out, Warning{"RELATIVE_IMAGES", len(missing), names(missing)})
	}
	if len(dup) > 0 {
		out = append(out, Warning{"DUPLICATE_IMAGES", len(dup), names(dup)})
	}
	if relAsset > 0 {
		out = append(out, Warning{Code: "RELATIVE_ASSETS", Count: relAsset})
	}
	if scripts > 0 {
		out = append(out, Warning{Code: "SCRIPTS_REMOVED", Count: scripts})
	}
	return out
}
