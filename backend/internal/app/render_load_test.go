package app_test

import (
	"fmt"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"
)

// heavyText là 2 MB mẫu `*a_ ` mà Marko không render nổi trong hạn: ai gửi cũng bị 400 hoặc 503/429.
func heavyText() string { return strings.Repeat("*a_ ", 2<<18) }

// Hai mươi người cùng gửi file nặng: chỉ nhận 400 hoặc 503; trong lúc đó người khác vẫn đọc được.
func TestTwentyUploadersOfHeavyFileDoNotBlockReaders(t *testing.T) {
	e := newEnv(t)
	reader := e.newUser("Đọc")
	rp := e.newProject(reader, "Bình thường")
	_, vid := e.uploadDoc(reader, rp, "a.md", "# Chào\n\nĐoạn văn **đậm** và `code`.\n")

	var mu sync.Mutex
	codes := map[string]int{}
	var wg sync.WaitGroup
	for i := 0; i < 20; i++ {
		u := e.newUser("Tấn công")
		p := e.newProject(u, "X")
		wg.Add(1)
		go func() {
			defer wg.Done()
			r := e.do(http.MethodPost, "/api/projects/"+p.String()+"/documents", u, file{"x.md", []byte(heavyText())})
			mu.Lock()
			codes[fmt.Sprintf("%d %s", r.status, r.code())]++
			mu.Unlock()
		}()
	}
	done := make(chan struct{})
	go func() { wg.Wait(); close(done) }()

	var worst time.Duration
	reads := 0
	time.Sleep(300 * time.Millisecond)
loop:
	for {
		select {
		case <-done:
			break loop
		case <-time.After(100 * time.Millisecond):
		}
		s := time.Now()
		if r := e.do(http.MethodGet, "/api/projects", reader, nil); r.status != http.StatusOK {
			t.Errorf("GET /api/projects khi có người gửi file nặng: HTTP %d", r.status)
		}
		if d := time.Since(s); d > worst {
			worst = d
		}
		if r := e.do(http.MethodGet, "/api/versions/"+vid.String()+"/render", reader, nil); r.status == http.StatusOK {
			reads++
		} else {
			t.Errorf("mở tài liệu khi có người gửi file nặng: HTTP %d %s", r.status, r.code())
		}
	}
	for k, n := range codes {
		if k != "400 DOCUMENT_TOO_COMPLEX" && k != "503 BUSY" {
			t.Errorf("%d lượt trả %q, muốn 400 DOCUMENT_TOO_COMPLEX hoặc 503 BUSY", n, k)
		}
	}
	if worst > 500*time.Millisecond {
		t.Errorf("GET /api/projects chậm nhất %v, muốn dưới 500 ms", worst)
	}
	if reads == 0 {
		t.Errorf("không mở được tài liệu lần nào trong lúc tải")
	}
	t.Logf("mã trả về: %v; GET /api/projects chậm nhất %v; mở tài liệu %d lần", codes, worst, reads)
}

// Một người gửi file nặng hai mươi lần cùng lúc: mỗi lượt hoặc bị 400 hoặc bị 429.
func TestOneUserSendingHeavyFileTwentyTimes(t *testing.T) {
	e := newEnv(t)
	u := e.newUser("Tấn công")
	p := e.newProject(u, "X")

	var mu sync.Mutex
	codes := map[string]int{}
	var wg sync.WaitGroup
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			r := e.do(http.MethodPost, "/api/projects/"+p.String()+"/documents", u, file{"x.md", []byte(heavyText())})
			mu.Lock()
			codes[fmt.Sprintf("%d %s", r.status, r.code())]++
			mu.Unlock()
		}()
	}
	wg.Wait()
	for k, n := range codes {
		if k != "400 DOCUMENT_TOO_COMPLEX" && k != "429 RATE_LIMITED" {
			t.Errorf("%d lượt trả %q, muốn 400 DOCUMENT_TOO_COMPLEX hoặc 429 RATE_LIMITED", n, k)
		}
	}
}

// Tài liệu nặng đã có trong database (chèn thẳng): lần mở đầu 400 không ETag, lần hai trả lỗi ngay.
func TestStoredHeavyVersionFailsOnceThenFast(t *testing.T) {
	e := newEnv(t)
	u := e.newUser("Đọc")
	p := e.newProject(u, "X")
	_, vid := e.uploadDoc(u, p, "a.md", "# Nhẹ\n")
	// 300 KB: giới hạn đọc khoảng 7,6 giây, còn render thực tế mất hơn 50 giây.
	e.exec(`update document_versions set content=$1 where id=$2`, strings.Repeat("*a_ ", 75<<10), vid)
	path := "/api/versions/" + vid.String() + "/render"

	first := e.do(http.MethodGet, path, u, nil)
	if first.status != http.StatusBadRequest || first.code() != "DOCUMENT_TOO_COMPLEX" {
		t.Fatalf("lần đầu: HTTP %d %s, muốn 400 DOCUMENT_TOO_COMPLEX", first.status, first.body)
	}
	if first.header.Get("ETag") != "" || first.header.Get("Cache-Control") == "private, no-cache" {
		t.Errorf("lỗi vẫn có ETag %q hoặc Cache-Control %q; trình duyệt sẽ nhớ lỗi",
			first.header.Get("ETag"), first.header.Get("Cache-Control"))
	}

	t0 := time.Now()
	second := e.do(http.MethodGet, path, u, nil)
	if second.status != http.StatusBadRequest || second.code() != "DOCUMENT_TOO_COMPLEX" {
		t.Errorf("lần hai: HTTP %d %s, muốn 400 DOCUMENT_TOO_COMPLEX", second.status, second.body)
	}
	if d := time.Since(t0); d > 200*time.Millisecond {
		t.Errorf("lần hai mất %v, muốn dưới 200 ms", d)
	}
}

// HTML lồng 600 cấp bị từ chối khi tải lên, với mã và message của thẻ lồng quá sâu.
func TestDeepHTMLUploadIsTooComplex(t *testing.T) {
	e := newEnv(t)
	u := e.newUser("A")
	p := e.newProject(u, "X")
	r := e.do(http.MethodPost, "/api/projects/"+p.String()+"/documents", u,
		file{"a.html", []byte(strings.Repeat("<div>", 600) + "x")})
	if r.status != http.StatusBadRequest || r.code() != "DOCUMENT_TOO_COMPLEX" {
		t.Fatalf("HTTP %d %s, muốn 400 DOCUMENT_TOO_COMPLEX", r.status, r.body)
	}
	if !strings.Contains(string(r.body), "512 cấp") {
		t.Errorf("message thiếu lý do lồng quá sâu: %s", r.body)
	}
}
