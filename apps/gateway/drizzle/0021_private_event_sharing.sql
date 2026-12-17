CREATE TABLE "private_event_sharing" (
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"revision" uuid DEFAULT gen_random_uuid() NOT NULL,
	"chibi" text,
	"grant" text,
	CONSTRAINT "private_event_sharing_event_id_user_id_pk" PRIMARY KEY("event_id","user_id"),
	CONSTRAINT "private_event_sharing_choice_ck" CHECK ((
    ("private_event_sharing"."chibi" IS NULL AND "private_event_sharing"."grant" IS NULL) OR
    ("private_event_sharing"."chibi" IS NOT NULL AND "private_event_sharing"."chibi" IN ('bob','braids','pony','hat')
      AND "private_event_sharing"."grant" IS NOT NULL AND "private_event_sharing"."grant" ~ '^[0-9a-f]{64}$')
  ))
);
--> statement-breakpoint
ALTER TABLE "private_event_sharing" ADD CONSTRAINT "private_event_sharing_entry_fk" FOREIGN KEY ("event_id","user_id") REFERENCES "public"."private_event_entries"("event_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "private_event_sharing_user_idx" ON "private_event_sharing" USING btree ("user_id");--> statement-breakpoint
-- Các thao tác V1/Quản trị vẫn có thể thu quyền. Đổi mã ngay trong giao dịch đó,
-- kể cả khi người học không mở bảng; không tự phục hồi khi bỏ chặn hoặc đổi lại tên.
CREATE FUNCTION revoke_private_event_sharing() RETURNS trigger LANGUAGE plpgsql AS $$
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
      AND (target_group IS NULL OR EXISTS (SELECT 1 FROM private_events e WHERE e.id = p.event_id AND e.group_id = target_group))
      AND (other_user IS NULL OR EXISTS (SELECT 1 FROM private_event_entries e WHERE e.event_id = p.event_id
        AND e.user_id = CASE WHEN p.user_id = actor THEN other_user ELSE actor END AND NOT e.withdrawn));
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER event_share_withdraw AFTER UPDATE OF withdrawn ON private_event_entries
  FOR EACH ROW WHEN (NEW.withdrawn) EXECUTE FUNCTION revoke_private_event_sharing();
--> statement-breakpoint
CREATE TRIGGER event_share_preview AFTER INSERT ON private_event_previews
  FOR EACH ROW EXECUTE FUNCTION revoke_private_event_sharing();
--> statement-breakpoint
CREATE TRIGGER event_share_account AFTER UPDATE OF is_guest, is_adult, delete_at ON users
  FOR EACH ROW WHEN (NEW.is_guest OR NEW.is_adult IS NOT TRUE OR NEW.delete_at IS NOT NULL)
  EXECUTE FUNCTION revoke_private_event_sharing();
--> statement-breakpoint
CREATE TRIGGER event_share_member AFTER UPDATE OF left_at, joined_at, joined_seq OR DELETE ON conversation_members
  FOR EACH ROW EXECUTE FUNCTION revoke_private_event_sharing();
--> statement-breakpoint
CREATE TRIGGER event_share_block AFTER INSERT ON user_blocks
  FOR EACH ROW EXECUTE FUNCTION revoke_private_event_sharing();
--> statement-breakpoint
CREATE TRIGGER event_share_rename AFTER UPDATE OF display_name, handle ON social_profiles
  FOR EACH ROW WHEN (OLD.display_name IS DISTINCT FROM NEW.display_name OR OLD.handle IS DISTINCT FROM NEW.handle)
  EXECUTE FUNCTION revoke_private_event_sharing();
--> statement-breakpoint
CREATE TRIGGER event_share_profile_remove AFTER DELETE ON social_profiles
  FOR EACH ROW EXECUTE FUNCTION revoke_private_event_sharing();
--> statement-breakpoint
CREATE TRIGGER event_share_restriction AFTER INSERT OR UPDATE OF until, lifted_at ON chat_restrictions
  FOR EACH ROW WHEN (NEW.lifted_at IS NULL) EXECUTE FUNCTION revoke_private_event_sharing();
--> statement-breakpoint
CREATE TRIGGER event_share_staff AFTER INSERT ON staff_roles
  FOR EACH ROW EXECUTE FUNCTION revoke_private_event_sharing();
