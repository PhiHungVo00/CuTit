CREATE TABLE "profile_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"target" text NOT NULL,
	"kind" text NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seen_at" timestamp with time zone,
	"done_at" timestamp with time zone,
	CONSTRAINT "profile_notices_target_ck" CHECK ("profile_notices"."target" in ('avatar', 'name')),
	CONSTRAINT "profile_notices_kind_ck" CHECK ("profile_notices"."kind" in ('change', 'removed'))
);
--> statement-breakpoint
ALTER TABLE "profile_notices" ADD CONSTRAINT "profile_notices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "profile_notices_user_target_uq" ON "profile_notices" USING btree ("user_id","target");