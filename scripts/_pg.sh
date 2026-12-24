# Dùng chung cho backup.sh và restore-check.sh (source, không chạy trực tiếp).
# Tách mật khẩu khỏi DATABASE_URL: tham số của pg_dump hiện trong danh sách tiến trình, biến môi trường thì không.
: "${DATABASE_URL:?Thiếu DATABASE_URL}"
PG_IMAGE=${PG_IMAGE:-postgres:16-alpine}
if [[ $DATABASE_URL =~ ^(postgres(ql)?://[^:/@]+):([^@]*)@(.+)$ ]]; then
  db_url="${BASH_REMATCH[1]}@${BASH_REMATCH[4]}"
  PGPASSWORD=$(printf '%b' "${BASH_REMATCH[3]//%/\\x}")
  export PGPASSWORD
else
  db_url=$DATABASE_URL
fi
pg() { docker run --rm -i -e PGPASSWORD "$PG_IMAGE" "$@"; }
