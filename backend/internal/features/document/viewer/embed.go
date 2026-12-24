// Package viewer nhúng viewer.js (build từ frontend/src/viewer bằng `npm run build:viewer`; không sửa tay).
package viewer

import _ "embed"

//go:embed viewer.js
var Script string
