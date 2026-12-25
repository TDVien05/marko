package app_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
)

type threadJSON struct {
	ID            uuid.UUID     `json:"id"`
	Anchor        *anchorIn     `json:"anchor"`
	ResolvedAt    *string       `json:"resolvedAt"`
	VersionNumber int           `json:"versionNumber"`
	Comments      []commentJSON `json:"comments"`
}

type commentJSON struct {
	ID       uuid.UUID `json:"id"`
	Body     string    `json:"body"`
	EditedAt *string   `json:"editedAt"`
	Deleted  bool      `json:"deleted"`
	Mentions []struct {
		ID uuid.UUID `json:"id"`
	} `json:"mentions"`
}

type anchorIn struct {
	Exact  string `json:"exact"`
	Prefix string `json:"prefix"`
	Suffix string `json:"suffix"`
	Start  int    `json:"start"`
	End    int    `json:"end"`
}

// listThreads đọc GET threads của tài liệu.
func (e *env) listThreads(u *user, docID uuid.UUID) []threadJSON {
	e.t.Helper()
	r := e.must(e.do(http.MethodGet, "/api/documents/"+docID.String()+"/threads", u, nil), http.StatusOK)
	return decode[struct {
		Threads []threadJSON `json:"threads"`
	}](e.t, r).Threads
}

// postThread gửi tạo thread với anchor tuỳ ý (nil: cả tài liệu).
func (e *env) postThread(u *user, docID, versionID uuid.UUID, anchor any, body string) resp {
	return e.do(http.MethodPost, "/api/documents/"+docID.String()+"/threads", u, map[string]any{
		"id": uuid.New(), "commentId": uuid.New(), "versionId": versionID,
		"anchor": anchor, "body": body, "mentionIds": []uuid.UUID{},
	})
}

func (e *env) resolve(u *user, threadID uuid.UUID, resolved bool) resp {
	return e.do(http.MethodPatch, "/api/threads/"+threadID.String(), u, map[string]bool{"resolved": resolved})
}

func (e *env) reply(u *user, threadID, commentID uuid.UUID, body string, mentions []uuid.UUID) resp {
	return e.do(http.MethodPost, "/api/threads/"+threadID.String()+"/comments", u,
		map[string]any{"id": commentID, "body": body, "mentionIds": mentions})
}

// Gửi lại cùng ID thì trả về bản đã có với 200, không tạo dòng mới và không gửi lại email.
func TestThreadRetryIsIdempotent(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	tid, cid := uuid.New(), uuid.New()
	body := newThreadBody(tid, cid, f.versionID, "Gửi một lần", []uuid.UUID{f.target.id})

	first := e.do(http.MethodPost, "/api/documents/"+f.docID.String()+"/threads", f.member, body)
	second := e.do(http.MethodPost, "/api/documents/"+f.docID.String()+"/threads", f.member, body)
	if first.status != 201 || second.status != 200 {
		t.Fatalf("lần 1 HTTP %d, lần 2 HTTP %d (muốn 201 rồi 200): %s", first.status, second.status, second.body)
	}
	if a, b := decode[threadJSON](t, first).ID, decode[threadJSON](t, second).ID; a != tid || b != tid {
		t.Errorf("ID thread không khớp: %v %v", a, b)
	}
	if n := query[int](e, `select count(*) from comments where id=$1`, cid); n != 1 {
		t.Errorf("%d comment, muốn 1", n)
	}
	e.closeApp()
	if n := len(e.mail.to(f.target.email)); n != 1 {
		t.Errorf("người được nhắc nhận %d email, muốn 1", n)
	}
}

func TestIDReuseIsConflict(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	url := "/api/documents/" + f.docID.String() + "/threads"

	body := newThreadBody(f.threadID, uuid.New(), f.versionID, "Cướp thread", nil)
	if r := e.do(http.MethodPost, url, f.target, body); r.status != 409 || r.code() != "CONFLICT" {
		t.Errorf("thread ID của người khác: HTTP %d %s, muốn 409 CONFLICT", r.status, r.body)
	}

	newID := uuid.New()
	body = newThreadBody(newID, f.commentID, f.versionID, "Dùng lại comment", nil)
	if r := e.do(http.MethodPost, url, f.member, body); r.status != 409 || r.code() != "CONFLICT" {
		t.Errorf("comment ID đã dùng: HTTP %d %s, muốn 409 CONFLICT", r.status, r.body)
	}
	if n := query[int](e, `select count(*) from threads where id=$1`, newID); n != 0 {
		t.Errorf("thread bị tạo dù comment ID trùng (còn %d dòng)", n)
	}

	if r := e.reply(f.target, f.threadID, f.commentID, "Cướp comment", nil); r.status != 409 || r.code() != "CONFLICT" {
		t.Errorf("reply dùng comment ID của người khác: HTTP %d %s, muốn 409", r.status, r.body)
	}
	if r := e.reply(f.member, f.threadID, f.commentID, "Bình luận mẫu", nil); r.status != 200 {
		t.Errorf("gửi lại reply cùng ID của chính mình: HTTP %d, muốn 200", r.status)
	}
}

func TestReplyReopensResolvedThread(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	e.must(e.resolve(f.member, f.threadID, true), http.StatusOK)
	e.must(e.reply(f.target, f.threadID, uuid.New(), "Mở lại nhé", nil), http.StatusCreated)
	th := e.listThreads(f.admin, f.docID)[0]
	if th.ResolvedAt != nil {
		t.Errorf("thread vẫn resolved sau khi có reply")
	}
	if n := query[int](e, `select count(*) from threads where id=$1 and resolved_at is null and resolved_by is null`, f.threadID); n != 1 {
		t.Errorf("trạng thái DB không được mở lại")
	}
}

func TestResolveAndReopen(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	r := e.must(e.resolve(f.target, f.threadID, true), http.StatusOK)
	if got := decode[struct {
		ResolvedBy *struct {
			ID uuid.UUID `json:"id"`
		} `json:"resolvedBy"`
	}](t, r).ResolvedBy; got == nil || got.ID != f.target.id {
		t.Errorf("resolvedBy không phải người resolve: %+v", got)
	}
	e.must(e.resolve(f.admin, f.threadID, false), http.StatusOK)
	if n := query[int](e, `select count(*) from threads where id=$1 and resolved_at is null`, f.threadID); n != 1 {
		t.Errorf("không mở lại được thread")
	}
}

func TestEditLabelAppearsOnlyForRealChanges(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	url := "/api/comments/" + f.commentID.String()
	r := e.must(e.do(http.MethodPatch, url, f.member, map[string]string{"body": "Đã sửa"}), http.StatusOK)
	if decode[commentJSON](t, r).EditedAt == nil {
		t.Errorf("sửa xong không có editedAt")
	}
	edited := query[string](e, `select edited_at::text from comments where id=$1`, f.commentID)
	e.must(e.do(http.MethodPatch, url, f.member, map[string]string{"body": "Đã sửa"}), http.StatusOK)
	if again := query[string](e, `select edited_at::text from comments where id=$1`, f.commentID); again != edited {
		t.Errorf("sửa với nội dung không đổi làm thay đổi editedAt")
	}
}

// Xoá: nội dung trống, comment còn lại giữ nguyên. Xoá comment cuối thì thread biến mất khỏi database.
func TestDeleteTombstoneAndLastDeletionRemovesThread(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	replyID := f.replyID // trả lời của target đã có sẵn trong fixture
	e.must(e.do(http.MethodDelete, "/api/comments/"+f.commentID.String(), f.member, nil), http.StatusNoContent)

	th := e.listThreads(f.admin, f.docID)
	if len(th) != 1 || len(th[0].Comments) != 2 {
		t.Fatalf("sau khi xoá một comment: %+v", th)
	}
	if c := th[0].Comments[0]; !c.Deleted || c.Body != "" || c.ID != f.commentID {
		t.Errorf("comment đã xoá: %+v, muốn deleted=true body rỗng", c)
	}
	if c := th[0].Comments[1]; c.Deleted || c.Body != "Trả lời của người khác" {
		t.Errorf("comment còn lại bị ảnh hưởng: %+v", c)
	}
	if r := e.do(http.MethodPatch, "/api/comments/"+f.commentID.String(), f.member, map[string]string{"body": "Sửa lại"}); r.status != 404 {
		t.Errorf("sửa comment đã xoá: HTTP %d, muốn 404", r.status)
	}

	e.must(e.do(http.MethodDelete, "/api/comments/"+replyID.String(), f.target, nil), http.StatusNoContent)
	if th := e.listThreads(f.admin, f.docID); len(th) != 0 {
		t.Errorf("thread không còn comment sống vẫn hiện: %d thread", len(th))
	}
	if n := query[int](e, `select count(*) from threads where id=$1`, f.threadID); n != 0 {
		t.Errorf("thread không còn comment sống vẫn còn trong database")
	}
}

// Thread trên version 1 vẫn hiện nguyên trạng sau khi có version 2, kèm số version gốc.
func TestThreadKeepsItsVersion(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	e.must(e.do(http.MethodPost, "/api/documents/"+f.docID.String()+"/versions", f.admin, file{"v2.md", []byte("# Mới\n\nkhác")}), http.StatusCreated)
	th := e.listThreads(f.member, f.docID)
	if len(th) != 1 || th[0].VersionNumber != 1 {
		t.Errorf("thread sau version mới: %+v, muốn versionNumber 1", th)
	}
	r := e.must(e.do(http.MethodGet, "/api/documents/"+f.docID.String()+"/threads", f.member, nil), http.StatusOK)
	if got := decode[struct {
		LatestVersion int `json:"latestVersion"`
	}](t, r).LatestVersion; got != 2 {
		t.Errorf("latestVersion %d, muốn 2", got)
	}
}

func TestVersionMustBelongToDocument(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	_, otherVersion := e.uploadDoc(f.admin, f.pid, "khac.md", "# Khác")
	if r := e.postThread(f.member, f.docID, otherVersion, nil, "Sai tài liệu"); r.status != 400 || r.code() != "INVALID_INPUT" {
		t.Errorf("version của tài liệu khác: HTTP %d %s, muốn 400", r.status, r.body)
	}
	if r := e.postThread(f.member, f.docID, uuid.New(), nil, "Không có version"); r.status != 400 {
		t.Errorf("version không tồn tại: HTTP %d, muốn 400", r.status)
	}
}

func TestMentionsKeepOnlyCurrentMembers(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	invited := e.newUser("Người được mời")
	e.grant(f.docID, invited, "commenter") // mời đích danh có tài khoản: nhắc được như thành viên
	body := newThreadBody(uuid.New(), uuid.New(), f.versionID, "Nhắc ba người", []uuid.UUID{f.target.id, f.other.id, invited.id})
	r := e.must(e.do(http.MethodPost, "/api/documents/"+f.docID.String()+"/threads", f.member, body), http.StatusCreated)
	mentions := decode[threadJSON](t, r).Comments[0].Mentions
	if len(mentions) != 2 || !hasID(mentions, f.target.id) || !hasID(mentions, invited.id) {
		t.Errorf("mention sau lọc: %+v, muốn thành viên và người được mời", mentions)
	}
	e.closeApp()
	if n := len(e.mail.to(f.other.email)); n != 0 {
		t.Errorf("người ngoài bị nhắc vẫn nhận %d email", n)
	}
	if n := len(e.mail.to(f.target.email)); n != 1 {
		t.Errorf("thành viên được nhắc nhận %d email, muốn 1", n)
	}
	if n := len(e.mail.to(invited.email)); n != 1 {
		t.Errorf("người được mời được nhắc nhận %d email, muốn 1", n)
	}
}

func hasID(ms []struct {
	ID uuid.UUID `json:"id"`
}, id uuid.UUID) bool {
	for _, m := range ms {
		if m.ID == id {
			return true
		}
	}
	return false
}

func TestAnchorValidation(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	anchor := func(exact, prefix string, start, end int) anchorIn {
		return anchorIn{Exact: exact, Prefix: prefix, Suffix: "", Start: start, End: end}
	}
	emoji := func(n int) string { return strings.Repeat("😀", n) } // mỗi emoji là 2 đơn vị UTF-16
	cases := []struct {
		name   string
		anchor any
		status int
	}{
		{"emoji đúng 2 đơn vị UTF-16", anchor("😀", "", 0, 2), 201},
		{"emoji đếm 1 đơn vị", anchor("😀", "", 0, 1), 400},
		{"chỉ khoảng trắng", anchor("   ", "", 0, 3), 400},
		{"exact rỗng", anchor("", "", 0, 0), 400},
		{"2000 đơn vị UTF-16", anchor(emoji(1000), "", 0, 2000), 201},
		{"2002 đơn vị UTF-16", anchor(emoji(1001), "", 0, 2002), 400},
		{"prefix 64 đơn vị", anchor("abcd", strings.Repeat("a", 64), 0, 4), 201},
		{"prefix 65 đơn vị", anchor("abcd", strings.Repeat("a", 65), 0, 4), 400},
		{"start âm", anchor("abcd", "", -1, 3), 400},
		{"end - start khác độ dài", anchor("abc", "", 0, 2), 400},
		{"NUL trong exact", anchor("a\x00b", "", 0, 3), 400},
		{"không có anchor (cả tài liệu)", nil, 201},
	}
	for _, c := range cases {
		r := e.postThread(f.member, f.docID, f.versionID, c.anchor, "Kiểm tra")
		if r.status != c.status {
			t.Errorf("%s: HTTP %d %s, muốn %d", c.name, r.status, r.body, c.status)
		}
	}
	for _, th := range e.listThreads(f.admin, f.docID) {
		if th.Anchor != nil && utf16Units(th.Anchor.Exact) != th.Anchor.End-th.Anchor.Start {
			t.Errorf("anchor lưu sai độ dài: %+v", th.Anchor)
		}
	}
}

// utf16Units đếm đơn vị UTF-16 như phía client (JavaScript).
func utf16Units(s string) int {
	n := 0
	for _, r := range s {
		if r >= 0x10000 {
			n += 2
		} else {
			n++
		}
	}
	return n
}

func TestBodyLimitsCountCodePoints(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	url := "/api/documents/" + f.docID.String() + "/threads"
	post := func(body string) resp {
		return e.do(http.MethodPost, url, f.member, newThreadBody(uuid.New(), uuid.New(), f.versionID, body, nil))
	}
	if r := post("   "); r.status != 400 || r.code() != "INVALID_INPUT" {
		t.Errorf("nội dung toàn khoảng trắng: HTTP %d %s", r.status, r.body)
	}
	if r := post(strings.Repeat("😀", 5000)); r.status != 201 {
		t.Errorf("5000 code point: HTTP %d %s, muốn 201", r.status, r.body)
	}
	if r := post(strings.Repeat("😀", 5001)); r.status != 400 {
		t.Errorf("5001 code point: HTTP %d, muốn 400", r.status)
	}
	r := e.must(post("  giữ nguyên chữ  "), http.StatusCreated)
	if got := decode[threadJSON](t, r).Comments[0].Body; got != "giữ nguyên chữ" {
		t.Errorf("nội dung sau trim: %q", got)
	}
}

func TestThreadListETag(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	path := "/api/documents/" + f.docID.String() + "/threads"
	first := e.must(e.do(http.MethodGet, path, f.member, nil), http.StatusOK)
	etag := first.header.Get("ETag")
	if etag == "" {
		t.Fatalf("thiếu ETag")
	}
	conditional := func(u *user, tag string) resp {
		req := newRequest(http.MethodGet, path, nil)
		req.Header.Set("If-None-Match", tag)
		return e.serve(req, u)
	}
	if r := conditional(f.member, etag); r.status != 304 || len(r.body) != 0 {
		t.Errorf("ETag khớp: HTTP %d, muốn 304 rỗng", r.status)
	}
	e.must(e.reply(f.target, f.threadID, uuid.New(), "Thêm", nil), http.StatusCreated)
	changed := conditional(f.member, etag)
	if changed.status != 200 || changed.header.Get("ETag") == etag {
		t.Errorf("sau khi có reply: HTTP %d, ETag cũ vẫn khớp", changed.status)
	}
	if r := conditional(f.other, changed.header.Get("ETag")); r.status != 404 {
		t.Errorf("người ngoài với ETag khớp: HTTP %d, muốn 404", r.status)
	}
}

func TestCommentRateLimit(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture() // đã dùng 1 lượt tạo thread
	for i := range 29 {
		e.must(e.reply(f.member, f.threadID, uuid.New(), fmt.Sprintf("Trả lời %d", i), nil), http.StatusCreated)
	}
	if r := e.reply(f.member, f.threadID, uuid.New(), "Quá nhanh", nil); r.status != 429 || r.code() != "RATE_LIMITED" {
		t.Errorf("lượt thứ 31 trong một phút: HTTP %d %s, muốn 429", r.status, r.body)
	}
}

func TestDocumentListShowsOpenThreads(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	open := func() int {
		r := e.must(e.do(http.MethodGet, "/api/projects/"+f.pid.String()+"/documents", f.member, nil), http.StatusOK)
		return decode[[]struct {
			OpenThreadCount int `json:"openThreadCount"`
		}](t, r)[0].OpenThreadCount
	}
	if n := open(); n != 1 {
		t.Errorf("openThreadCount %d, muốn 1", n)
	}
	e.must(e.resolve(f.member, f.threadID, true), http.StatusOK)
	if n := open(); n != 0 {
		t.Errorf("sau khi resolve: openThreadCount %d, muốn 0", n)
	}
}

func TestWholeDocumentThreadHasNullAnchor(t *testing.T) {
	e := newEnv(t)
	f := e.newFixture()
	r := e.must(e.postThread(f.member, f.docID, f.versionID, nil, "Cả tài liệu"), http.StatusCreated)
	if got := decode[threadJSON](t, r); got.Anchor != nil {
		t.Errorf("thread cả tài liệu có anchor: %+v", got.Anchor)
	}
}
