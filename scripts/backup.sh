#!/usr/bin/env bash
set -euo pipefail
umask 077
source "$(dirname "$0")/_pg.sh"
dir=${1:-backups}
mkdir -p "$dir"
tmp=$(mktemp "$dir/.tmp.XXXXXX")
trap 'rm -f "$tmp"' EXIT
pg pg_dump -Fc --no-owner --no-acl -d "$db_url" </dev/null >"$tmp"
pg pg_restore -l <"$tmp" >/dev/null
out="$dir/marko-$(date -u +%Y%m%dT%H%M%SZ).dump"
mv "$tmp" "$out"
files=("$dir"/marko-*.dump)
if ((${#files[@]} > 7)); then rm -f "${files[@]:0:${#files[@]}-7}"; fi
echo "Đã sao lưu: $out"
