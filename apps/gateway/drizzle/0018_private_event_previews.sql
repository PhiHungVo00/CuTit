CREATE TABLE "private_event_previews" (
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	CONSTRAINT "private_event_previews_event_id_user_id_pk" PRIMARY KEY("event_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "private_event_previews" ADD CONSTRAINT "private_event_previews_event_id_private_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."private_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private_event_previews" ADD CONSTRAINT "private_event_previews_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "private_event_previews_user_idx" ON "private_event_previews" USING btree ("user_id");