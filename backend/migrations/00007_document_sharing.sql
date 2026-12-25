-- +goose Up
-- Chia sẻ từng tài liệu. Tài liệu đã có đều 'restricted': không tài liệu nào tự thành công khai.
alter table documents add column link_role text not null default 'restricted'
  check (link_role in ('restricted', 'viewer', 'commenter', 'editor'));

create table document_shares (
  document_id uuid not null references documents on delete cascade,
  email       text not null check (email = lower(email)),
  role        text not null check (role in ('viewer', 'commenter', 'editor')),
  invited_by  uuid references users on delete set null,
  send_failed boolean not null default false,
  created_at  timestamptz not null default now(),
  primary key (document_id, email)
);
create index document_shares_email on document_shares (email);

-- Nơi DUY NHẤT tính vai trò: 0 không có quyền, 1 viewer, 2 commenter, 3 editor, 4 owner. Tài liệu không tồn tại: null.
-- usr không có trong users (khách) thì link chỉ cho xem.
-- +goose StatementBegin
create function document_role(doc uuid, usr uuid) returns integer language sql stable as $$
  select case when u.id is null then least(l.r, 1)
    else greatest(
      case m.role when 'admin' then 4 when 'member' then 2 else 0 end,
      coalesce(array_position(array['viewer','commenter','editor'], s.role), 0),
      l.r) end
  from documents d
  cross join lateral (select coalesce(array_position(array['viewer','commenter','editor'], d.link_role), 0) as r) l
  left join users u on u.id = usr
  left join memberships m on m.project_id = d.project_id and m.user_id = u.id
  left join document_shares s on s.document_id = d.id and s.email = u.email
  where d.id = doc
$$;
-- +goose StatementEnd

-- +goose Down
drop function document_role(uuid, uuid);
drop table document_shares;
alter table documents drop column link_role;
