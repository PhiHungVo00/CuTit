CREATE TABLE "push_broadcast_deliveries" (
	"broadcast_id" uuid NOT NULL,
	"token_id" uuid NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"lease_token" uuid,
	"claimed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_broadcast_deliveries_broadcast_id_token_id_pk" PRIMARY KEY("broadcast_id","token_id"),
	CONSTRAINT "push_broadcast_deliveries_status_ck" CHECK ("push_broadcast_deliveries"."status" in ('queued', 'sending', 'sent', 'failed', 'invalid', 'skipped')),
	CONSTRAINT "push_broadcast_deliveries_attempts_ck" CHECK ("push_broadcast_deliveries"."attempts" >= 0)
);
--> statement-breakpoint
CREATE TABLE "push_broadcasts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"title_vi" text NOT NULL,
	"body_vi" text NOT NULL,
	"title_en" text NOT NULL,
	"body_en" text NOT NULL,
	"target_path" text NOT NULL,
	"locale_filter" text DEFAULT 'all' NOT NULL,
	"scheduled_at" timestamp with time zone,
	"confirmed_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"previewed_at" timestamp with time zone,
	"created_by" uuid,
	"confirmed_by" uuid,
	"snapshot_done" boolean DEFAULT false NOT NULL,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"target_count" integer DEFAULT 0 NOT NULL,
	"sent_count" integer DEFAULT 0 NOT NULL,
	"failed_count" integer DEFAULT 0 NOT NULL,
	"invalid_token_count" integer DEFAULT 0 NOT NULL,
	"skipped_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_broadcasts_status_ck" CHECK ("push_broadcasts"."status" in ('draft', 'scheduled', 'sending', 'sent', 'cancelled', 'failed')),
	CONSTRAINT "push_broadcasts_locale_ck" CHECK ("push_broadcasts"."locale_filter" in ('all', 'vi', 'en')),
	CONSTRAINT "push_broadcasts_title_vi_ck" CHECK (char_length("push_broadcasts"."title_vi") between 1 and 65),
	CONSTRAINT "push_broadcasts_title_en_ck" CHECK (char_length("push_broadcasts"."title_en") between 1 and 65),
	CONSTRAINT "push_broadcasts_body_vi_ck" CHECK (char_length("push_broadcasts"."body_vi") between 1 and 180),
	CONSTRAINT "push_broadcasts_body_en_ck" CHECK (char_length("push_broadcasts"."body_en") between 1 and 180),
	CONSTRAINT "push_broadcasts_counts_ck" CHECK ("push_broadcasts"."target_count" >= 0 and "push_broadcasts"."sent_count" >= 0 and "push_broadcasts"."failed_count" >= 0 and "push_broadcasts"."invalid_token_count" >= 0 and "push_broadcasts"."skipped_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "private_events" DROP CONSTRAINT "private_events_step_ck";--> statement-breakpoint
ALTER TABLE "private_events" DROP CONSTRAINT "private_events_publish_ck";--> statement-breakpoint
ALTER TABLE "private_events" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "private_events" ADD COLUMN "cancelled_reason" text;--> statement-breakpoint
ALTER TABLE "push_tokens" ADD COLUMN "announcements_opt_in" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "push_tokens" ADD COLUMN "announcements_consent_id" uuid;--> statement-breakpoint
ALTER TABLE "push_tokens" ADD COLUMN "announcements_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "push_tokens" ADD COLUMN "family_id" uuid;--> statement-breakpoint
ALTER TABLE "push_broadcast_deliveries" ADD CONSTRAINT "push_broadcast_deliveries_broadcast_id_push_broadcasts_id_fk" FOREIGN KEY ("broadcast_id") REFERENCES "public"."push_broadcasts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_broadcast_deliveries" ADD CONSTRAINT "push_broadcast_deliveries_token_id_push_tokens_id_fk" FOREIGN KEY ("token_id") REFERENCES "public"."push_tokens"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_broadcasts" ADD CONSTRAINT "push_broadcasts_created_by_admin_accounts_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admin_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_broadcasts" ADD CONSTRAINT "push_broadcasts_confirmed_by_admin_accounts_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."admin_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "push_broadcast_deliveries_token_idx" ON "push_broadcast_deliveries" USING btree ("token_id");--> statement-breakpoint
CREATE INDEX "push_broadcast_deliveries_updated_idx" ON "push_broadcast_deliveries" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX "push_broadcasts_status_sched_idx" ON "push_broadcasts" USING btree ("status","scheduled_at");--> statement-breakpoint
CREATE INDEX "push_tokens_family_idx" ON "push_tokens" USING btree ("user_id","family_id");--> statement-breakpoint
CREATE INDEX "push_tokens_announcements_idx" ON "push_tokens" USING btree ("locale","app_build") WHERE "push_tokens"."announcements_opt_in" = true and "push_tokens"."announcements_consent_id" is not null and "push_tokens"."disabled_at" is null;--> statement-breakpoint
ALTER TABLE "private_events" ADD CONSTRAINT "private_events_cancel_ck" CHECK (("private_events"."state" = 'cancelled') = ("private_events"."cancelled_at" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "private_events" ADD CONSTRAINT "private_events_cancel_reason_ck" CHECK ("private_events"."cancelled_reason" is null or char_length("private_events"."cancelled_reason") between 1 and 500);--> statement-breakpoint
ALTER TABLE "private_events" ADD CONSTRAINT "private_events_step_ck" CHECK ("private_events"."state" in ('draft', 'pending', 'approved', 'published', 'cancelled'));--> statement-breakpoint
ALTER TABLE "private_events" ADD CONSTRAINT "private_events_publish_ck" CHECK (("private_events"."state" in ('published', 'cancelled')) = ("private_events"."published_at" IS NOT NULL AND "private_events"."published_seq" IS NOT NULL));