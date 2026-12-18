CREATE TABLE "private_event_entries" (
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"anonymous_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"score" integer,
	"withdrawn" boolean DEFAULT false NOT NULL,
	CONSTRAINT "private_event_entries_event_id_user_id_pk" PRIMARY KEY("event_id","user_id"),
	CONSTRAINT "private_event_score_ck" CHECK ("private_event_entries"."score" between 0 and 5 AND (not "private_event_entries"."withdrawn" OR "private_event_entries"."score" is null))
);
--> statement-breakpoint
CREATE TABLE "private_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"title" text NOT NULL,
	"state" text NOT NULL,
	"created_by" uuid,
	"version" integer NOT NULL,
	"questions" jsonb NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"published_at" timestamp with time zone,
	"published_seq" bigint,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "private_events_schedule_ck" CHECK ("private_events"."starts_at" < "private_events"."ends_at" AND "private_events"."ends_at" < "private_events"."expires_at"),
	CONSTRAINT "private_events_step_ck" CHECK ("private_events"."state" in ('draft', 'pending', 'approved', 'published')),
	CONSTRAINT "private_events_publish_ck" CHECK (("private_events"."state" = 'published') = ("private_events"."published_at" IS NOT NULL AND "private_events"."published_seq" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "private_event_entries" ADD CONSTRAINT "private_event_entries_event_id_private_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."private_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private_event_entries" ADD CONSTRAINT "private_event_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private_events" ADD CONSTRAINT "private_events_group_id_conversations_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private_events" ADD CONSTRAINT "private_events_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "private_event_entries_user_idx" ON "private_event_entries" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "private_events_group_idx" ON "private_events" USING btree ("group_id","starts_at");--> statement-breakpoint
CREATE INDEX "private_events_expiry_idx" ON "private_events" USING btree ("expires_at");