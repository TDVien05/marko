package app_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"marko/internal/app"
	"marko/internal/platform/config"
	"marko/internal/platform/mail"
	"marko/internal/platform/token"
)

const appOrigin = "http://localhost:5173"

var (
	loginRe  = regexp.MustCompile(`/auth/verify\?token=([A-Za-z0-9_-]+)`)
	inviteRe = regexp.MustCompile(`/invite/([A-Za-z0-9_-]+)`)
)

// env là một app đang chạy (limiter và bộ đếm riêng) nối vào marko_test.
type env struct {
	t    *testing.T
	pool *pgxpool.Pool
	app  *app.App
	mail *fakeMailer
}

func newEnv(t *testing.T) *env {
	t.Helper()
	return newEnvWithMailer(t, &fakeMailer{})
}

func newEnvWithMailer(t *testing.T, m *fakeMailer) *env {
	t.Helper()
	return newEnvWithConfig(t, m, config.Config{AppOrigin: appOrigin, MailFrom: "Marko <no-reply@marko.local>"})
}

// newEnvWithConfig dựng app với cấu hình tuỳ ý (vd. APP_ORIGIN https hoặc Google đã cấu hình).
func newEnvWithConfig(t *testing.T, m *fakeMailer, cfg config.Config) *env {
	t.Helper()
	if testPool == nil {
		t.Skip("DATABASE_URL chưa đặt: bỏ qua test cần database")
	}
	a, err := app.New(cfg, testPool, m)
	if err != nil {
		t.Fatal(err)
	}
	e := &env{t: t, pool: testPool, app: a, mail: m}
	t.Cleanup(e.closeApp)
	return e
}

// with trả về bản env dùng t khác (cho subtest), dùng chung app và database.
func (e *env) with(t *testing.T) *env {
	c := *e
	c.t = t
	return &c
}

// closeApp chờ mọi việc nền (email) xong. Sau khi gọi thì app không nhận việc nền nữa.
func (e *env) closeApp() {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if err := e.app.Close(ctx); err != nil {
		e.t.Errorf("App.Close không chờ xong việc nền: %v", err)
	}
}

type resp struct {
	status int
	header http.Header
	body   []byte
}

// code trả về error.code trong JSON lỗi, "" nếu không có.
func (r resp) code() string {
	var b struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	_ = json.Unmarshal(r.body, &b)
	return b.Error.Code
}

func (r resp) cookie(name string) *http.Cookie {
	for _, c := range (&http.Response{Header: r.header}).Cookies() {
		if c.Name == name {
			return c
		}
	}
	return nil
}

// file là một upload multipart, gửi ở field "file".
type file struct {
	name string
	data []byte
}

// newRequest dựng request; method thay đổi dữ liệu mặc định có Origin đúng. Không dùng t nên an toàn trong goroutine.
func newRequest(method, path string, body any) *http.Request {
	var rd io.Reader
	ct := "application/json"
	switch b := body.(type) {
	case nil:
	case file:
		var buf bytes.Buffer
		mw := multipart.NewWriter(&buf)
		fw, err := mw.CreateFormFile("file", b.name)
		if err != nil {
			panic(err)
		}
		if _, err := fw.Write(b.data); err != nil {
			panic(err)
		}
		if err := mw.Close(); err != nil {
			panic(err)
		}
		rd, ct = &buf, mw.FormDataContentType()
	default:
		data, err := json.Marshal(b)
		if err != nil {
			panic(err)
		}
		rd = bytes.NewReader(data)
	}
	req := httptest.NewRequest(method, path, rd)
	req.Header.Set("Content-Type", ct)
	if method != http.MethodGet {
		req.Header.Set("Origin", appOrigin)
	}
	return req
}

// serve chạy request qua toàn bộ chuỗi middleware; u nil là khách.
func (e *env) serve(req *http.Request, u *user) resp {
	if u != nil {
		req.AddCookie(&http.Cookie{Name: "marko_session", Value: u.cookie})
	}
	rec := httptest.NewRecorder()
	e.app.Handler.ServeHTTP(rec, req)
	return resp{status: rec.Code, header: rec.Header(), body: rec.Body.Bytes()}
}

func (e *env) do(method, path string, u *user, body any) resp {
	return e.serve(newRequest(method, path, body), u)
}

// must kiểm tra mã HTTP rồi trả về response để dùng tiếp.
func (e *env) must(r resp, status int) resp {
	e.t.Helper()
	if r.status != status {
		e.t.Fatalf("HTTP %d, muốn %d: %s", r.status, status, r.body)
	}
	return r
}

func decode[T any](t *testing.T, r resp) T {
	t.Helper()
	var v T
	if err := json.Unmarshal(r.body, &v); err != nil {
		t.Fatalf("JSON không hợp lệ: %v: %s", err, r.body)
	}
	return v
}

// fakeMailer ghi lại email thay vì gửi. fail và delay dùng để mô phỏng lỗi SMTP và máy chủ chậm.
// block: email tới địa chỉ khớp sẽ treo tới khi ctx hết hạn (SMTP không phản hồi).
type fakeMailer struct {
	mu    sync.Mutex
	msgs  []mail.Message
	fail  func(to string) bool
	delay time.Duration
	block func(to string) bool
}

func (m *fakeMailer) Send(ctx context.Context, msg mail.Message) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if m.block != nil && m.block(msg.To) {
		<-ctx.Done()
		return ctx.Err()
	}
	if m.delay > 0 {
		time.Sleep(m.delay)
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.fail != nil && m.fail(msg.To) {
		return errors.New("smtp: máy chủ từ chối")
	}
	m.msgs = append(m.msgs, msg)
	return nil
}

func (m *fakeMailer) setFail(f func(string) bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.fail = f
}

// to trả về các email đã gửi thành công tới addr, theo thứ tự gửi.
func (m *fakeMailer) to(addr string) []mail.Message {
	m.mu.Lock()
	defer m.mu.Unlock()
	var out []mail.Message
	for _, msg := range m.msgs {
		if msg.To == addr {
			out = append(out, msg)
		}
	}
	return out
}

// waitMail chờ email nền mới tới addr (nhiều hơn before bản) và trả về bản mới nhất. Có hạn 5 giây.
func (e *env) waitMail(addr string, before int) mail.Message {
	e.t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for {
		if msgs := e.mail.to(addr); len(msgs) > before {
			return msgs[len(msgs)-1]
		}
		if time.Now().After(deadline) {
			e.t.Fatalf("không nhận được email tới %s", addr)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func tokenIn(t *testing.T, msg mail.Message, re *regexp.Regexp) string {
	t.Helper()
	m := re.FindStringSubmatch(msg.Text)
	if m == nil {
		t.Fatalf("email %q không có token", msg.Subject)
	}
	return m[1]
}

func (e *env) exec(sql string, args ...any) {
	e.t.Helper()
	if _, err := e.pool.Exec(context.Background(), sql, args...); err != nil {
		e.t.Fatalf("exec %s: %v", sql, err)
	}
}

// query đọc một giá trị từ database.
func query[T any](e *env, sql string, args ...any) T {
	e.t.Helper()
	var v T
	if err := e.pool.QueryRow(context.Background(), sql, args...).Scan(&v); err != nil {
		e.t.Fatalf("query %s: %v", sql, err)
	}
	return v
}

type user struct {
	id     uuid.UUID
	email  string
	name   string
	cookie string
}

func randEmail() string {
	return "u" + strings.ReplaceAll(uuid.NewString(), "-", "") + "@example.test"
}

// newUser tạo người dùng và session thật (token băm như app), không qua email.
func (e *env) newUser(name string) *user { return e.newUserAt(name, randEmail()) }

func (e *env) newUserAt(name, email string) *user {
	e.t.Helper()
	u := &user{id: uuid.New(), email: email, name: name}
	e.exec(`insert into users (id,email,name) values ($1,$2,$3)`, u.id, u.email, u.name)
	raw, hash := token.New()
	e.exec(`insert into sessions (token_hash,user_id) values ($1,$2)`, hash, u.id)
	u.cookie = raw
	return u
}

func (e *env) addMember(pid uuid.UUID, u *user, role string) {
	e.t.Helper()
	e.exec(`insert into memberships (project_id,user_id,role) values ($1,$2,$3)`, pid, u.id, role)
}

type idBox struct {
	ID uuid.UUID `json:"id"`
}

func (e *env) newProject(admin *user, name string) uuid.UUID {
	e.t.Helper()
	r := e.must(e.do(http.MethodPost, "/api/projects", admin, map[string]string{"name": name}), http.StatusCreated)
	return decode[idBox](e.t, r).ID
}

// uploadDoc tải file thành tài liệu mới, trả về ID tài liệu và version đầu tiên.
func (e *env) uploadDoc(admin *user, pid uuid.UUID, name, content string) (uuid.UUID, uuid.UUID) {
	e.t.Helper()
	r := e.must(e.do(http.MethodPost, "/api/projects/"+pid.String()+"/documents", admin, file{name, []byte(content)}), http.StatusCreated)
	docID := decode[struct {
		Document idBox `json:"document"`
	}](e.t, r).Document.ID
	return docID, query[uuid.UUID](e, `select id from document_versions where document_id=$1 order by number desc limit 1`, docID)
}

func newThreadBody(threadID, commentID, versionID uuid.UUID, body string, mentions []uuid.UUID) map[string]any {
	return map[string]any{
		"id": threadID, "commentId": commentID, "versionId": versionID,
		"anchor": map[string]any{"exact": "đoạn", "prefix": "", "suffix": "", "start": 0, "end": 4},
		"body":   body, "mentionIds": mentions,
	}
}

// thread tạo thread trên đoạn cố định, trả về ID thread và comment đầu.
func (e *env) thread(u *user, docID, versionID uuid.UUID, body string) (uuid.UUID, uuid.UUID) {
	e.t.Helper()
	tid, cid := uuid.New(), uuid.New()
	e.must(e.do(http.MethodPost, "/api/documents/"+docID.String()+"/threads", u, newThreadBody(tid, cid, versionID, body, nil)), http.StatusCreated)
	return tid, cid
}

// invite gửi lời mời qua API rồi trả về ID lời mời và token lấy từ email.
func (e *env) invite(admin *user, pid uuid.UUID, email string) (uuid.UUID, string) {
	e.t.Helper()
	before := len(e.mail.to(email))
	e.must(e.do(http.MethodPost, "/api/projects/"+pid.String()+"/invitations", admin,
		map[string]any{"emails": []string{email}, "role": "member"}), http.StatusOK)
	id := query[uuid.UUID](e, `select id from invitations where project_id=$1 and email=$2 and accepted_at is null`, pid, email)
	return id, tokenIn(e.t, e.waitMail(email, before), inviteRe)
}

// requestLink xin link đăng nhập và trả về token trong email.
func (e *env) requestLink(email, next string) string {
	e.t.Helper()
	addr := strings.ToLower(strings.TrimSpace(email))
	before := len(e.mail.to(addr))
	e.must(e.do(http.MethodPost, "/api/auth/magic-link", nil, map[string]string{"email": email, "next": next}), http.StatusNoContent)
	return tokenIn(e.t, e.waitMail(addr, before), loginRe)
}
