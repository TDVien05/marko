package app_test

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/url"
	"os"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"marko/internal/platform/db"
)

// testPool trỏ tới database marko_test. Nil khi DATABASE_URL không đặt: mỗi test cần database sẽ bỏ qua.
var testPool *pgxpool.Pool

func TestMain(m *testing.M) {
	slog.SetDefault(slog.New(slog.NewTextHandler(io.Discard, nil))) // log request làm nhiễu output test
	if dsn := os.Getenv("DATABASE_URL"); dsn != "" {
		if err := setupTestDB(dsn); err != nil {
			fmt.Fprintln(os.Stderr, "không chuẩn bị được marko_test:", err)
			os.Exit(1)
		}
	}
	code := m.Run()
	if testPool != nil {
		testPool.Close()
	}
	os.Exit(code)
}

// setupTestDB xoá và tạo lại marko_test rồi chạy migration như cmd/server. Chỉ đụng tới marko_test.
func setupTestDB(dsn string) error {
	ctx := context.Background()
	adminURL, err := withDatabase(dsn, "postgres", false)
	if err != nil {
		return err
	}
	conn, err := pgx.Connect(ctx, adminURL)
	if err != nil {
		return err
	}
	defer conn.Close(ctx)
	if _, err := conn.Exec(ctx, "DROP DATABASE IF EXISTS marko_test WITH (FORCE)"); err != nil {
		return err
	}
	if _, err := conn.Exec(ctx, "CREATE DATABASE marko_test"); err != nil {
		return err
	}

	testURL, err := withDatabase(dsn, "marko_test", true)
	if err != nil {
		return err
	}
	pool, err := db.Connect(ctx, testURL)
	if err != nil {
		return err
	}
	var name string
	if err := pool.QueryRow(ctx, "select current_database()").Scan(&name); err != nil || name != "marko_test" {
		pool.Close()
		return fmt.Errorf("kết nối nhầm database %q (lỗi: %v)", name, err)
	}
	if err := db.Migrate(ctx, pool); err != nil {
		pool.Close()
		return err
	}
	testPool = pool
	return nil
}

// withDatabase đổi tên database trong URL. pool=true thêm giới hạn kết nối cho test đồng thời.
func withDatabase(dsn, name string, pool bool) (string, error) {
	u, err := url.Parse(dsn)
	if err != nil {
		return "", err
	}
	u.Path = "/" + name
	if pool {
		q := u.Query()
		q.Set("pool_max_conns", "20")
		u.RawQuery = q.Encode()
	}
	return u.String(), nil
}
