#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/_pg.sh"
dump=${1:?Cách dùng: restore-check.sh <file.dump>}
sql="select table_name, (xpath('//c/text()', query_to_xml(format('select count(*) c from public.%I', table_name), false, true, '')))[1] from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1"
c=$(docker run -d --rm -e POSTGRES_PASSWORD=tmp -e POSTGRES_DB=marko "$PG_IMAGE")
trap 'docker rm -f "$c" >/dev/null 2>&1 || true' EXIT
for _ in {1..60}; do docker exec "$c" pg_isready -q -h 127.0.0.1 -U postgres -d marko && break; sleep 1; done
docker exec -i "$c" pg_restore --no-owner --no-acl --exit-on-error -U postgres -d marko <"$dump"
got=$(docker exec "$c" psql -XAt -v ON_ERROR_STOP=1 -U postgres -d marko -c "$sql")
want=$(pg psql -XAt -v ON_ERROR_STOP=1 -d "$db_url" -c "$sql" </dev/null)
echo "$got"
[[ -n $got ]] && diff <(echo "$want") <(echo "$got") || { echo "Số dòng lệch (< nguồn, > bản khôi phục)" >&2; exit 1; }
echo "Khôi phục được, số dòng khớp."
