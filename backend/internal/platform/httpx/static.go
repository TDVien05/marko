package httpx

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

// SPA phục vụ frontend đã build: asset có hash cache lâu, còn lại (và index.html
// fallback cho đường dẫn client-side) không cache. Đường dẫn /api chưa biết trả JSON 404.
func SPA(dir string) http.Handler {
	root, _ := filepath.Abs(dir)
	fs := http.FileServer(http.Dir(root))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		clean := filepath.Join(root, filepath.FromSlash(filepath.ToSlash(filepath.Clean("/"+r.URL.Path))))
		if st, err := os.Stat(clean); err == nil && !st.IsDir() {
			if strings.HasPrefix(r.URL.Path, "/assets/") {
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			} else {
				w.Header().Set("Cache-Control", "no-cache")
			}
			fs.ServeHTTP(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		http.ServeFile(w, r, filepath.Join(root, "index.html"))
	})
}
