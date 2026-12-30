ALTER TABLE "content_entries" DROP CONSTRAINT "content_entries_kind_ck";--> statement-breakpoint
ALTER TABLE "chat_reports" ADD COLUMN "target_type" text DEFAULT 'message' NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_reports" ADD COLUMN "target_field" text;--> statement-breakpoint
ALTER TABLE "chat_reports" ADD COLUMN "call_id" uuid;--> statement-breakpoint
ALTER TABLE "chat_reports" ADD COLUMN "target_info" jsonb;--> statement-breakpoint
ALTER TABLE "push_broadcasts" ADD COLUMN "hidden_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chat_reports" ADD CONSTRAINT "chat_reports_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_reports" ADD CONSTRAINT "chat_reports_target_type_ck" CHECK ("chat_reports"."target_type" in ('message', 'profile', 'group', 'call'));--> statement-breakpoint
ALTER TABLE "chat_reports" ADD CONSTRAINT "chat_reports_target_field_ck" CHECK ("chat_reports"."target_field" is null or ("chat_reports"."target_type" = 'profile' and "chat_reports"."target_field" in ('photo', 'display_name', 'handle')));--> statement-breakpoint
ALTER TABLE "content_entries" ADD CONSTRAINT "content_entries_kind_ck" CHECK ("content_entries"."kind" in ('course', 'unit', 'word', 'sentence', 'letter', 'rime', 'syllable', 'media', 'situation', 'story', 'dialogue', 'roleplay_scenario', 'culture_card', 'honorific_pair', 'dialect_entry', 'app_page', 'placement_question', 'tone_set', 'pitch_reference'));