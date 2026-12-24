-- +goose Up
create table users (
  id          uuid primary key,
  email       text not null unique check (email = lower(email)),
  name        text not null,
  avatar_url  text,
  created_at  timestamptz not null default now()
);

create table login_tokens (
  token_hash text primary key,
  email      text not null,
  next       text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table sessions (
  token_hash   text primary key,
  user_id      uuid not null references users on delete cascade,
  last_used_at timestamptz not null default now(),
  created_at   timestamptz not null default now()
);
create index on sessions (user_id);

create table projects (
  id           uuid primary key,
  name         text not null check (char_length(name) between 1 and 100),
  description  text not null default '' check (char_length(description) <= 500),
  created_by   uuid references users on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table memberships (
  project_id     uuid not null references projects on delete cascade,
  user_id        uuid not null references users on delete cascade,
  role           text not null check (role in ('admin', 'member')),
  email_enabled  boolean not null default true,
  joined_at      timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index on memberships (user_id);

create table invitations (
  id           uuid primary key,
  project_id   uuid not null references projects on delete cascade,
  email        text not null check (email = lower(email)),
  role         text not null check (role in ('admin', 'member')),
  token_hash   text not null unique,
  invited_by   uuid references users on delete set null,
  expires_at   timestamptz not null,
  accepted_at  timestamptz,
  send_failed  boolean not null default false,
  created_at   timestamptz not null default now()
);
create unique index on invitations (project_id, email) where accepted_at is null;

create table documents (
  id           uuid primary key,
  project_id   uuid not null references projects on delete cascade,
  title        text not null check (char_length(title) between 1 and 200),
  format       text not null check (format in ('markdown', 'html')),
  created_by   uuid references users on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index on documents (project_id, updated_at desc);

create table document_versions (
  id           uuid primary key,
  document_id  uuid not null references documents on delete cascade,
  number       integer not null check (number > 0),
  filename     text not null,
  content      text not null,
  uploaded_by  uuid references users on delete set null,
  created_at   timestamptz not null default now(),
  unique (document_id, number),
  unique (document_id, id)
);

create table threads (
  id           uuid primary key,
  document_id  uuid not null references documents on delete cascade,
  version_id   uuid not null,
  anchor       jsonb,
  resolved_at  timestamptz,
  resolved_by  uuid references users on delete set null,
  created_at   timestamptz not null default now(),
  foreign key (document_id, version_id)
    references document_versions (document_id, id) on delete cascade
);
create index on threads (document_id);

create table comments (
  id          uuid primary key,
  thread_id   uuid not null references threads on delete cascade,
  author_id   uuid references users on delete set null,
  body        text not null check (char_length(body) <= 5000),
  created_at  timestamptz not null default now(),
  edited_at   timestamptz,
  deleted_at  timestamptz
);
create index on comments (thread_id, created_at);

create table comment_mentions (
  comment_id  uuid not null references comments on delete cascade,
  user_id     uuid not null references users on delete cascade,
  primary key (comment_id, user_id)
);

-- +goose Down
drop table comment_mentions, comments, threads, document_versions, documents, invitations,
  memberships, projects, sessions, login_tokens, users;
