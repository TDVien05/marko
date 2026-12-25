-- +goose Up
-- Đề xuất sửa: nội dung thay cho đoạn trong anchor ('' là xoá đoạn). Người và lúc quyết định dùng resolved_by, resolved_at.
alter table threads
  add column suggestion text check (char_length(suggestion) <= 2000),
  add column decision   text check (decision in ('accepted', 'rejected')),
  add constraint threads_suggestion_anchor check (suggestion is null or anchor is not null),
  add constraint threads_decision_suggestion check (decision is null or suggestion is not null);

-- +goose Down
alter table threads drop column decision, drop column suggestion;
