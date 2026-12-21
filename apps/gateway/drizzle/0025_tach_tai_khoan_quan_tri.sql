-- Tách tài khoản quản trị ra bảng riêng (spec docs/superpowers/specs/2026-12-21-tach-tai-khoan-quan-tri-design.md).
-- Viết tay (máy trên mây không chạy được drizzle-kit); snapshot 0025 dựng từ 0024 theo đúng schema.ts.
CREATE TABLE "admin_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"username" text NOT NULL,
	"password_hash" text NOT NULL,
	"email" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"password_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"disabled_at" timestamp with time zone,
	CONSTRAINT "admin_accounts_username_unique" UNIQUE("username"),
	CONSTRAINT "admin_accounts_username_ck" CHECK ("admin_accounts"."username" = lower("admin_accounts"."username") and char_length("admin_accounts"."username") between 3 and 24)
);
--> statement-breakpoint
-- Chuyển nhân sự còn vai trò sang tài khoản quản trị, GIỮ NGUYÊN id (cột "người làm", nhật ký, bí mật TOTP vẫn khớp)
INSERT INTO "admin_accounts" ("id", "username", "password_hash", "email")
SELECT u."id", i."subject", c."password_hash",
	(SELECT e."subject" FROM "identities" e WHERE e."user_id" = u."id" AND e."provider" = 'email' AND e."email_verified" ORDER BY e."subject" LIMIT 1)
FROM "users" u
JOIN "identities" i ON i."user_id" = u."id" AND i."provider" = 'password'
JOIN "password_credentials" c ON c."user_id" = u."id"
WHERE u."deleted_at" IS NULL AND EXISTS (SELECT 1 FROM "staff_roles" r WHERE r."user_id" = u."id");
--> statement-breakpoint
-- Cấp vai trò / xem đáp án không còn đụng danh tính người học
DROP TRIGGER IF EXISTS "event_share_staff" ON "staff_roles";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "event_share_preview" ON "private_event_previews";
--> statement-breakpoint
DELETE FROM "staff_roles" WHERE "user_id" NOT IN (SELECT "id" FROM "admin_accounts");
--> statement-breakpoint
DELETE FROM "staff_totp" WHERE "user_id" NOT IN (SELECT "id" FROM "admin_accounts");
--> statement-breakpoint
DELETE FROM "staff_invites" WHERE "user_id" NOT IN (SELECT "id" FROM "admin_accounts");
--> statement-breakpoint
DELETE FROM "admin_sessions" WHERE "user_id" NOT IN (SELECT "id" FROM "admin_accounts");
--> statement-breakpoint
DELETE FROM "private_event_previews" WHERE "user_id" NOT IN (SELECT "id" FROM "admin_accounts");
--> statement-breakpoint
UPDATE "staff_roles" SET "granted_by" = NULL WHERE "granted_by" IS NOT NULL AND "granted_by" NOT IN (SELECT "id" FROM "admin_accounts");
--> statement-breakpoint
UPDATE "feedback_events" SET "actor_user_id" = NULL WHERE "actor_user_id" IS NOT NULL AND "actor_user_id" NOT IN (SELECT "id" FROM "admin_accounts");
--> statement-breakpoint
UPDATE "chat_reports" SET "resolved_by" = NULL WHERE "resolved_by" IS NOT NULL AND "resolved_by" NOT IN (SELECT "id" FROM "admin_accounts");
--> statement-breakpoint
UPDATE "chat_restrictions" SET "created_by" = NULL WHERE "created_by" IS NOT NULL AND "created_by" NOT IN (SELECT "id" FROM "admin_accounts");
--> statement-breakpoint
UPDATE "content_entries" SET "edited_by" = NULL WHERE "edited_by" IS NOT NULL AND "edited_by" NOT IN (SELECT "id" FROM "admin_accounts");
--> statement-breakpoint
UPDATE "content_entries" SET "reviewed_by" = NULL WHERE "reviewed_by" IS NOT NULL AND "reviewed_by" NOT IN (SELECT "id" FROM "admin_accounts");
--> statement-breakpoint
UPDATE "content_releases" SET "published_by" = NULL WHERE "published_by" IS NOT NULL AND "published_by" NOT IN (SELECT "id" FROM "admin_accounts");
--> statement-breakpoint
UPDATE "content_audio" SET "edited_by" = NULL WHERE "edited_by" IS NOT NULL AND "edited_by" NOT IN (SELECT "id" FROM "admin_accounts");
--> statement-breakpoint
UPDATE "content_audio" SET "reviewed_by" = NULL WHERE "reviewed_by" IS NOT NULL AND "reviewed_by" NOT IN (SELECT "id" FROM "admin_accounts");
--> statement-breakpoint
UPDATE "content_jobs" SET "created_by" = NULL WHERE "created_by" IS NOT NULL AND "created_by" NOT IN (SELECT "id" FROM "admin_accounts");
--> statement-breakpoint
UPDATE "private_events" SET "created_by" = NULL WHERE "created_by" IS NOT NULL AND "created_by" NOT IN (SELECT "id" FROM "admin_accounts");
--> statement-breakpoint
-- Đăng nhập lại sau khi cập nhật
UPDATE "admin_sessions" SET "revoked_at" = now() WHERE "revoked_at" IS NULL;
--> statement-breakpoint
ALTER TABLE "staff_roles" DROP CONSTRAINT "staff_roles_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "staff_roles" RENAME COLUMN "user_id" TO "admin_id";
--> statement-breakpoint
ALTER TABLE "staff_roles" ADD CONSTRAINT "staff_roles_admin_id_admin_accounts_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admin_accounts"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "staff_totp" DROP CONSTRAINT "staff_totp_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "staff_totp" RENAME COLUMN "user_id" TO "admin_id";
--> statement-breakpoint
ALTER TABLE "staff_totp" ADD CONSTRAINT "staff_totp_admin_id_admin_accounts_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admin_accounts"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "staff_invites" DROP CONSTRAINT "staff_invites_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "staff_invites" RENAME COLUMN "user_id" TO "admin_id";
--> statement-breakpoint
ALTER TABLE "staff_invites" ADD CONSTRAINT "staff_invites_admin_id_admin_accounts_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admin_accounts"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "admin_sessions" DROP CONSTRAINT "admin_sessions_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "admin_sessions" RENAME COLUMN "user_id" TO "admin_id";
--> statement-breakpoint
ALTER TABLE "admin_sessions" ADD CONSTRAINT "admin_sessions_admin_id_admin_accounts_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admin_accounts"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "private_event_previews" DROP CONSTRAINT "private_event_previews_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "private_event_previews" RENAME COLUMN "user_id" TO "admin_id";
--> statement-breakpoint
ALTER TABLE "private_event_previews" ADD CONSTRAINT "private_event_previews_admin_id_admin_accounts_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admin_accounts"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "staff_roles" RENAME CONSTRAINT "staff_roles_user_id_role_pk" TO "staff_roles_admin_id_role_pk";
--> statement-breakpoint
ALTER TABLE "private_event_previews" RENAME CONSTRAINT "private_event_previews_event_id_user_id_pk" TO "private_event_previews_event_id_admin_id_pk";
--> statement-breakpoint
ALTER INDEX "admin_sessions_user_idx" RENAME TO "admin_sessions_admin_idx";
--> statement-breakpoint
ALTER INDEX "private_event_previews_user_idx" RENAME TO "private_event_previews_admin_idx";
--> statement-breakpoint
ALTER TABLE "staff_roles" DROP CONSTRAINT "staff_roles_granted_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "staff_roles" ADD CONSTRAINT "staff_roles_granted_by_admin_accounts_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."admin_accounts"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "feedback_events" DROP CONSTRAINT "feedback_events_actor_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "feedback_events" ADD CONSTRAINT "feedback_events_actor_user_id_admin_accounts_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."admin_accounts"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "chat_reports" DROP CONSTRAINT "chat_reports_resolved_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "chat_reports" ADD CONSTRAINT "chat_reports_resolved_by_admin_accounts_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."admin_accounts"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "chat_restrictions" DROP CONSTRAINT "chat_restrictions_created_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "chat_restrictions" ADD CONSTRAINT "chat_restrictions_created_by_admin_accounts_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admin_accounts"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "content_entries" DROP CONSTRAINT "content_entries_edited_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "content_entries" ADD CONSTRAINT "content_entries_edited_by_admin_accounts_id_fk" FOREIGN KEY ("edited_by") REFERENCES "public"."admin_accounts"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "content_entries" DROP CONSTRAINT "content_entries_reviewed_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "content_entries" ADD CONSTRAINT "content_entries_reviewed_by_admin_accounts_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."admin_accounts"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "content_releases" DROP CONSTRAINT "content_releases_published_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "content_releases" ADD CONSTRAINT "content_releases_published_by_admin_accounts_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."admin_accounts"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "content_audio" DROP CONSTRAINT "content_audio_edited_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "content_audio" ADD CONSTRAINT "content_audio_edited_by_admin_accounts_id_fk" FOREIGN KEY ("edited_by") REFERENCES "public"."admin_accounts"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "content_audio" DROP CONSTRAINT "content_audio_reviewed_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "content_audio" ADD CONSTRAINT "content_audio_reviewed_by_admin_accounts_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."admin_accounts"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "content_jobs" DROP CONSTRAINT "content_jobs_created_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "content_jobs" ADD CONSTRAINT "content_jobs_created_by_admin_accounts_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admin_accounts"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "private_events" DROP CONSTRAINT "private_events_created_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "private_events" ADD CONSTRAINT "private_events_created_by_admin_accounts_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admin_accounts"("id") ON DELETE set null ON UPDATE no action;
