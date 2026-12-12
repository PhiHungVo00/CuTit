CREATE TABLE "content_audio" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"text" text NOT NULL,
	"dialect" text NOT NULL,
	"blob_key" text NOT NULL,
	"sha256" text NOT NULL,
	"status" text NOT NULL,
	"origin" text NOT NULL,
	"edited_by" uuid,
	"reviewed_by" uuid,
	"needs_human" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_audio_dialect_ck" CHECK ("content_audio"."dialect" in ('north', 'central', 'south')),
	CONSTRAINT "content_audio_status_ck" CHECK ("content_audio"."status" in ('draft', 'in_review', 'approved', 'rejected', 'superseded')),
	CONSTRAINT "content_audio_origin_ck" CHECK ("content_audio"."origin" in ('seed', 'upload', 'record', 'worker'))
);
--> statement-breakpoint
CREATE TABLE "content_entries" (
	"id" text NOT NULL,
	"kind" text NOT NULL,
	"rev" integer NOT NULL,
	"status" text NOT NULL,
	"origin" text NOT NULL,
	"doc" jsonb NOT NULL,
	"edited_by" uuid,
	"edited_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"reject_reason" text,
	"deprecated" boolean DEFAULT false NOT NULL,
	CONSTRAINT "content_entries_id_rev_pk" PRIMARY KEY("id","rev"),
	CONSTRAINT "content_entries_status_ck" CHECK ("content_entries"."status" in ('draft', 'in_review', 'approved', 'rejected', 'superseded')),
	CONSTRAINT "content_entries_kind_ck" CHECK ("content_entries"."kind" in ('course', 'unit', 'word', 'sentence', 'letter', 'rime', 'syllable', 'media', 'situation', 'story', 'dialogue')),
	CONSTRAINT "content_entries_origin_ck" CHECK ("content_entries"."origin" in ('manual', 'import:xlsx', 'import:csv', 'import:zip', 'import:json', 'import:ai', 'seed')),
	CONSTRAINT "content_entries_rev_ck" CHECK ("content_entries"."rev" >= 1)
);
--> statement-breakpoint
CREATE TABLE "content_id_seq" (
	"kind" text PRIMARY KEY NOT NULL,
	"next" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "content_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"status" text NOT NULL,
	"payload" jsonb NOT NULL,
	"result" jsonb,
	"error" text,
	"created_by" uuid,
	"locked_by" text,
	"locked_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_jobs_kind_ck" CHECK ("content_jobs"."kind" in ('import', 'tts')),
	CONSTRAINT "content_jobs_status_ck" CHECK ("content_jobs"."status" in ('queued', 'running', 'ready', 'failed', 'accepted'))
);
--> statement-breakpoint
CREATE TABLE "content_releases" (
	"version" integer PRIMARY KEY NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_by" uuid,
	"manifest" jsonb NOT NULL,
	"rolled_back_from" integer,
	"snapshot" jsonb NOT NULL,
	"audio_map" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "content_releases_version_ck" CHECK ("content_releases"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "tts_stations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"token_hash" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "tts_stations_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "content_audio" ADD CONSTRAINT "content_audio_edited_by_users_id_fk" FOREIGN KEY ("edited_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_audio" ADD CONSTRAINT "content_audio_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_entries" ADD CONSTRAINT "content_entries_edited_by_users_id_fk" FOREIGN KEY ("edited_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_entries" ADD CONSTRAINT "content_entries_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_jobs" ADD CONSTRAINT "content_jobs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_releases" ADD CONSTRAINT "content_releases_published_by_users_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tts_stations" ADD CONSTRAINT "tts_stations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "content_audio_one_approved_uq" ON "content_audio" USING btree ("text","dialect") WHERE "content_audio"."status" = 'approved';--> statement-breakpoint
CREATE INDEX "content_entries_kind_status_idx" ON "content_entries" USING btree ("kind","status");--> statement-breakpoint
CREATE UNIQUE INDEX "content_entries_one_approved_uq" ON "content_entries" USING btree ("id") WHERE "content_entries"."status" = 'approved';--> statement-breakpoint
CREATE UNIQUE INDEX "content_entries_one_editing_uq" ON "content_entries" USING btree ("id") WHERE "content_entries"."status" in ('draft', 'in_review');--> statement-breakpoint
CREATE INDEX "content_jobs_status_idx" ON "content_jobs" USING btree ("status","created_at");