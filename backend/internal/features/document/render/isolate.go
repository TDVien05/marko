package render

import (
	"bufio"
	"context"
	"encoding/gob"
	"errors"
	"log/slog"
	"os"
	"os/exec"
	"runtime/debug"
	"runtime/metrics"
	"time"
)

// goldmark, bluemonday và html.Parse không nhận context, nên cách duy nhất dừng được một mẫu chậm chưa biết trước
// là chạy chúng trong tiến trình con của chính binary này rồi giết. Con nói chuyện bằng gob qua stdin, stdout.

const (
	childEnv     = "MARKO_RENDER_CHILD"
	maxChildMem  = 1 << 30
	maxPageBytes = 64 << 20
)

var (
	ErrTooComplex = errors.New("tài liệu tốn quá nhiều thời gian hoặc bộ nhớ để render")
	ErrTooDeep    = errors.New("thẻ HTML lồng nhau quá 512 cấp")
)

type job struct{ Viewer, Theme, Origin, Format, Content string }

// reply của con: hỏi một ảnh (Key), hoặc kết thúc bằng Page, TooDeep hay TooComplex.
type reply struct {
	Key                 string
	Page                *Page
	TooDeep, TooComplex bool
}

type image struct {
	URI string
	OK  bool
}

// init chặn trước main và TestMain, nên server, `go run` và mọi binary test đều tự làm được vai con.
func init() {
	if os.Getenv(childEnv) != "" {
		child()
		os.Exit(0)
	}
}

func child() {
	debug.SetGCPercent(200)
	debug.SetMemoryLimit(maxChildMem * 3 / 4)
	time.AfterFunc(time.Minute, func() { os.Exit(4) }) // mất cha hoặc kẹt thì không ở lại mãi; hạn lớn nhất của cha là 30 giây
	go func() {
		m := []metrics.Sample{{Name: "/memory/classes/total:bytes"}, {Name: "/memory/classes/heap/released:bytes"}}
		for range time.Tick(20 * time.Millisecond) {
			if metrics.Read(m); m[0].Value.Uint64()-m[1].Value.Uint64() > maxChildMem {
				os.Exit(3)
			}
		}
	}()
	in, out := gob.NewDecoder(bufio.NewReader(os.Stdin)), gob.NewEncoder(os.Stdout)
	var j job
	if in.Decode(&j) != nil {
		os.Exit(1)
	}
	r, err := New(j.Viewer, j.Theme, j.Origin)
	if err != nil {
		os.Exit(1)
	}
	page, err := r.RenderWith(j.Format, j.Content, func(key string) (string, bool) {
		var a image
		if out.Encode(reply{Key: key}) != nil || in.Decode(&a) != nil {
			os.Exit(1)
		}
		return a.URI, a.OK
	})
	res := reply{Page: &page}
	switch {
	case errors.Is(err, ErrTooDeep):
		res = reply{TooDeep: true}
	case err != nil:
		os.Exit(1)
	case len(page.HTML) > maxPageBytes:
		res = reply{TooComplex: true}
	}
	if out.Encode(res) != nil {
		os.Exit(1)
	}
}

// RenderIsolated như RenderWith nhưng chạy trong tiến trình con, bị giết khi ctx kết thúc. Con hết hạn, hết bộ nhớ
// hoặc chết giữa chừng thì trả ErrTooComplex; người gọi huỷ thì trả context.Canceled.
func (r *Renderer) RenderIsolated(ctx context.Context, format, content string, embed Embed) (Page, error) {
	exe, err := os.Executable()
	if err != nil {
		return Page{}, err
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	cmd := exec.CommandContext(ctx, exe)
	cmd.Env = []string{childEnv + "=1", "GOMAXPROCS=2"} // không đưa DATABASE_URL hay API key cho con
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return Page{}, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return Page{}, err
	}
	if err := cmd.Start(); err != nil {
		return Page{}, err
	}
	page, err := talk(gob.NewEncoder(stdin), gob.NewDecoder(bufio.NewReader(stdout)), job{r.viewer, r.theme, r.origin, format, content}, embed)
	if err == nil || errors.Is(err, ErrTooDeep) {
		_ = stdin.Close()
		_ = cmd.Wait()
		return page, err
	}
	canceled := ctx.Err() == context.Canceled // trước khi tự huỷ để giết con
	cancel()
	_ = cmd.Wait()
	if canceled {
		return Page{}, context.Canceled
	}
	slog.Warn("render bị dừng", "format", format, "bytes", len(content), "state", cmd.ProcessState.String())
	return Page{}, ErrTooComplex
}

func talk(in *gob.Encoder, out *gob.Decoder, j job, embed Embed) (Page, error) {
	if err := in.Encode(j); err != nil {
		return Page{}, err
	}
	for {
		var m reply
		if err := out.Decode(&m); err != nil {
			return Page{}, err
		}
		switch {
		case m.Page != nil:
			if m.Page.Warnings == nil { // gob không phân biệt [] với nil, còn API phải trả []
				m.Page.Warnings = []Warning{}
			}
			return *m.Page, nil
		case m.TooDeep:
			return Page{}, ErrTooDeep
		case m.TooComplex:
			return Page{}, ErrTooComplex
		}
		var a image
		if embed != nil {
			a.URI, a.OK = embed(m.Key)
		}
		if err := in.Encode(a); err != nil {
			return Page{}, err
		}
	}
}
