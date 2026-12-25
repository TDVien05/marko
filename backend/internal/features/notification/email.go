package notification

import (
	"strconv"
	"strings"

	"marko/internal/platform/mail"
)

const maxMailItems = 20

func trunc(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n]) + "…"
	}
	return s
}

func (s *Service) link(r mailRow) string {
	base := s.cfg.AppOrigin + "/p/" + r.ProjectID.String() + "/d/" + r.DocID.String()
	switch {
	case r.ThreadID != nil:
		return base + "?thread=" + r.ThreadID.String()
	case r.Version != nil:
		return base + "?v=" + strconv.Itoa(*r.Version)
	}
	return base
}

func heading(r mailRow) string {
	actor := "Người dùng đã xoá"
	if r.ActorName != nil {
		actor = *r.ActorName
	}
	doc := `"` + trunc(r.DocTitle, 80) + `"`
	switch r.Kind {
	case Mention:
		return actor + " đã nhắc đến bạn trong " + doc
	case Reply:
		return actor + " đã trả lời trong thread bạn tham gia ở " + doc
	case Version:
		n := 0
		if r.Version != nil {
			n = *r.Version
		}
		return actor + " đã tải lên version " + strconv.Itoa(n) + " của " + doc
	}
	if r.Suggestion != nil {
		return actor + " đã đề xuất sửa " + doc
	}
	return actor + " đã comment trên " + doc
}

func item(r mailRow) mail.Item {
	it := mail.Item{Heading: heading(r), Quote: trunc(strings.TrimSpace(r.Quote), 300)}
	if r.Kind != Version {
		actor := "Người dùng đã xoá"
		if r.ActorName != nil {
			actor = *r.ActorName
		}
		body := r.Body
		if r.Suggestion != nil {
			change := "Đề xuất xoá đoạn này."
			if *r.Suggestion != "" {
				change = "Đề xuất sửa thành: " + *r.Suggestion
			}
			body = strings.TrimSpace(change + "\n" + body)
		}
		it.Body = actor + ":\n" + body
	}
	return it
}

// build dựng email cho một nhóm (cùng người nhận, cùng tài liệu). Một mục: như email đơn lẻ; nhiều mục: gộp, mỗi mục có link riêng.
func (s *Service) build(rows []mailRow) (mail.Message, error) {
	first := rows[0]
	c := mail.Content{
		Paragraphs: []string{"Project: " + first.ProjectName + " · Tài liệu: " + first.DocTitle},
		Footer:     "Bạn có thể tắt email thông báo của project này trong phần cài đặt project.",
	}
	if first.ProjectName == "" { // người nhận không thuộc project: được mời xem tài liệu này
		c.Paragraphs = []string{"Tài liệu: " + first.DocTitle}
		c.Footer = "Bạn nhận email này vì tài liệu được chia sẻ với bạn."
	}
	if len(rows) == 1 {
		it := item(first)
		c.Subject, c.Heading = it.Heading, it.Heading
		it.Heading = ""
		if it != (mail.Item{}) {
			c.Items = []mail.Item{it}
		}
		c.ActionLabel, c.ActionURL = "Xem thread", s.link(first)
		if first.Kind == Version {
			c.ActionLabel = "Xem tài liệu"
		}
		return c.Message(first.Email)
	}
	c.Subject = strconv.Itoa(len(rows)) + ` thông báo mới trong "` + trunc(first.DocTitle, 80) + `"`
	c.Heading = c.Subject
	for i, r := range rows {
		if i == maxMailItems {
			c.Items = append(c.Items, mail.Item{Body: "và " + strconv.Itoa(len(rows)-maxMailItems) + " thông báo khác."})
			break
		}
		it := item(r)
		it.URL = s.link(r)
		c.Items = append(c.Items, it)
	}
	return c.Message(first.Email)
}
