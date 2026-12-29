ALTER TABLE "refresh_tokens" ADD COLUMN "app_channel" text;--> statement-breakpoint
ALTER TABLE "refresh_tokens" ADD COLUMN "app_build" integer;--> statement-breakpoint
ALTER TABLE "feedback_reports" ADD COLUMN "app_channel" text;