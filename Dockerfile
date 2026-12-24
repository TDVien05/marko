# syntax=docker/dockerfile:1

# 1) Frontend. `npm run build` cũng ghi viewer.js vào ../backend, nên giữ nguyên bố cục thư mục.
FROM node:22-alpine AS web
WORKDIR /src
COPY frontend/package*.json frontend/
RUN cd frontend && npm ci
COPY frontend frontend
COPY backend backend
RUN cd frontend && npm run build

# 2) Backend (nhúng viewer.js do bước 1 tạo).
FROM golang:1.26-alpine AS api
WORKDIR /src/backend
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY --from=web /src/backend ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/marko ./cmd/server

# 3) Image chạy: nhỏ, không phải root.
FROM alpine:3.22
RUN apk add --no-cache ca-certificates tzdata \
 && adduser -D -u 10001 marko
WORKDIR /app
COPY --from=api /out/marko /app/marko
COPY --from=web /src/frontend/dist /app/static
ENV STATIC_DIR=/app/static PORT=8080
USER marko
EXPOSE 8080
ENTRYPOINT ["/app/marko"]
