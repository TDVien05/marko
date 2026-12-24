-- +goose Up
create table document_images (
  id             uuid primary key,   -- đổi mỗi lần thay ảnh, dùng cho ETag
  document_id    uuid not null,
  version_number integer not null,   -- version mới nhất lúc upload
  name           text not null,      -- tên file cuối, NFC, chữ thường
  content_type   text not null check (content_type in ('image/png', 'image/jpeg', 'image/gif', 'image/webp')),
  data           bytea not null check (octet_length(data) between 1 and 2097152),
  created_at     timestamptz not null default now(),
  unique (document_id, name, version_number),
  foreign key (document_id, version_number)
    references document_versions (document_id, number) on delete cascade
);

-- +goose Down
drop table document_images;
