package mail

import (
	"bytes"
	"html/template"
	"strings"
)

// Item là một mục trong email: tiêu đề, đoạn trích, nội dung (giữ xuống dòng) và link riêng, mọi trường đều tuỳ chọn.
type Item struct {
	Heading string
	Quote   string
	Body    string
	URL     string
}

// Content là nội dung một email giao dịch; html/template tự escape mọi trường.
type Content struct {
	Subject     string
	Heading     string
	Paragraphs  []string
	Items       []Item // các mục (comment, version), tuỳ chọn
	ActionLabel string
	ActionURL   string
	Footer      string
}

var htmlTpl = template.Must(template.New("mail").Parse(`<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px;background:#f4f4f5;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:8px;padding:28px">
<tr><td>
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3">{{.Heading}}</h1>
{{range .Paragraphs}}<p style="margin:0 0 12px;font-size:15px;line-height:1.6">{{.}}</p>
{{end}}{{range .Items}}{{if .Heading}}<h2 style="margin:16px 0 8px;font-size:16px;line-height:1.4">{{.Heading}}</h2>
{{end}}{{if .Quote}}<blockquote style="margin:0 0 12px;padding:8px 12px;border-left:3px solid #d4d4d8;color:#52525b;font-size:14px;line-height:1.5">{{.Quote}}</blockquote>
{{end}}{{if .Body}}<div style="margin:0 0 12px;font-size:15px;line-height:1.6;white-space:pre-wrap">{{.Body}}</div>
{{end}}{{if .URL}}<p style="margin:0 0 12px;font-size:14px"><a href="{{.URL}}">Xem</a> · <span style="font-size:13px;color:#52525b;word-break:break-all">{{.URL}}</span></p>
{{end}}{{end}}{{if .ActionURL}}<p style="margin:20px 0"><a href="{{.ActionURL}}" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:6px;font-size:15px">{{.ActionLabel}}</a></p>
<p style="margin:0 0 12px;font-size:13px;color:#52525b;word-break:break-all">Hoặc mở liên kết: {{.ActionURL}}</p>
{{end}}{{if .Footer}}<p style="margin:16px 0 0;font-size:12px;color:#71717a;line-height:1.5">{{.Footer}}</p>{{end}}
</td></tr></table></td></tr></table></body></html>`))

// Render trả về bản text và HTML.
func (c Content) Render() (text, html string, err error) {
	var hb bytes.Buffer
	if err = htmlTpl.Execute(&hb, c); err != nil {
		return "", "", err
	}
	var tb strings.Builder
	tb.WriteString(c.Heading + "\n\n")
	for _, p := range c.Paragraphs {
		tb.WriteString(p + "\n\n")
	}
	for _, it := range c.Items {
		if it.Heading != "" {
			tb.WriteString(it.Heading + "\n")
		}
		if it.Quote != "" {
			tb.WriteString("> " + strings.ReplaceAll(it.Quote, "\n", "\n> ") + "\n")
		}
		if it.Body != "" {
			tb.WriteString(it.Body + "\n")
		}
		if it.URL != "" {
			tb.WriteString("Xem: " + it.URL + "\n")
		}
		tb.WriteString("\n")
	}
	if c.ActionURL != "" {
		tb.WriteString(c.ActionLabel + ": " + c.ActionURL + "\n\n")
	}
	if c.Footer != "" {
		tb.WriteString("--\n" + c.Footer + "\n")
	}
	return tb.String(), hb.String(), nil
}

// Message dựng Message gửi cho một người nhận.
func (c Content) Message(to string) (Message, error) {
	text, html, err := c.Render()
	if err != nil {
		return Message{}, err
	}
	return Message{To: to, Subject: c.Subject, Text: text, HTML: html}, nil
}
