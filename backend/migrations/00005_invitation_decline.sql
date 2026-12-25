-- +goose Up
-- Người nhận từ chối: dòng vẫn còn để admin thấy; gửi lại hoặc mời lại thì xoá mốc này.
alter table invitations add column declined_at timestamptz;

-- +goose Down
alter table invitations drop column declined_at;
