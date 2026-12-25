-- +goose Up
-- Bản đang gửi giữ dòng đến mốc này; bị tắt giữa chừng thì hết mốc bản khác gửi lại.
alter table notifications add column email_claimed_until timestamptz;

-- +goose Down
alter table notifications drop column email_claimed_until;
