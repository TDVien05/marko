-- +goose Up
create table notifications (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users on delete cascade,
  document_id   uuid not null references documents on delete cascade,
  comment_id    uuid references comments on delete cascade,
  version_id    uuid references document_versions on delete cascade,
  kind          text not null check (kind in ('mention', 'reply', 'thread', 'version')),
  created_at    timestamptz not null default now(),
  read_at       timestamptz,
  email_done_at timestamptz,                        -- đã gửi, hoặc quyết định không gửi
  email_after   timestamptz not null default now(), -- mốc tính thời gian chờ, lùi lại khi gửi lỗi
  email_tries   smallint not null default 0,
  check (num_nonnulls(comment_id, version_id) = 1),
  unique (comment_id, user_id)
);
create index on notifications (user_id, created_at desc);
create index on notifications (document_id);
create index on notifications (user_id, document_id) where email_done_at is null;

-- +goose Down
drop table notifications;
