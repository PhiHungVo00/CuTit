ALTER TABLE "private_events" ALTER COLUMN "group_id" DROP NOT NULL;
--> statement-breakpoint
-- Rời một nhóm bất kỳ thu quyền ở mọi sự kiện chung, thà thu thừa còn hơn lộ tên.
CREATE OR REPLACE FUNCTION revoke_private_event_sharing() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  actor uuid;
  other_user uuid;
  target_event uuid;
  target_group uuid;
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'private_event_entries' THEN
      DELETE FROM private_event_sharing WHERE event_id = NEW.event_id AND user_id = NEW.user_id;
      RETURN NULL;
    WHEN 'private_event_previews' THEN
      actor := NEW.user_id;
      target_event := NEW.event_id;
    WHEN 'users' THEN actor := NEW.id;
    WHEN 'conversation_members' THEN
      actor := OLD.user_id;
      target_group := OLD.conversation_id;
    WHEN 'user_blocks' THEN
      actor := NEW.blocker_id;
      other_user := NEW.blocked_id;
    WHEN 'social_profiles' THEN actor := OLD.user_id;
    ELSE actor := NEW.user_id;
  END CASE;
  -- Cùng khóa với cổng V2 trước khi đọc điều kiện/ghi đồng ý. Không khóa dòng chia sẻ
  -- thay cho hàng users: lần bật đầu tiên chưa có dòng để khóa. Khóa theo id như chặn bạn.
  PERFORM id FROM users WHERE id = actor OR id = other_user ORDER BY id FOR NO KEY UPDATE;
  UPDATE private_event_sharing AS p
    SET chibi = NULL, "grant" = NULL, revision = gen_random_uuid()
    WHERE (p.user_id = actor OR p.user_id = other_user)
      AND (target_event IS NULL OR p.event_id = target_event)
      AND (target_group IS NULL OR EXISTS (SELECT 1 FROM private_events e WHERE e.id = p.event_id AND (e.group_id IS NULL OR e.group_id = target_group)))
      AND (other_user IS NULL OR EXISTS (SELECT 1 FROM private_event_entries e WHERE e.event_id = p.event_id
        AND e.user_id = CASE WHEN p.user_id = actor THEN other_user ELSE actor END AND NOT e.withdrawn));
  RETURN NULL;
END;
$$;
