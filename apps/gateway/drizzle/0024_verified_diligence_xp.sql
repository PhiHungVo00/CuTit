CREATE TABLE "verified_xp_choices" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"revision" uuid NOT NULL,
	"granted_at" timestamp with time zone,
	"policy" text NOT NULL,
	CONSTRAINT "verified_xp_choices_revision_unique" UNIQUE("revision")
);
--> statement-breakpoint
CREATE TABLE "verified_xp_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"grant" uuid NOT NULL,
	"kind" text NOT NULL,
	"target" text NOT NULL,
	"dialect" text NOT NULL,
	"version" integer NOT NULL,
	"opened_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	"speech" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"xp" integer,
	CONSTRAINT "verified_xp_runs_result" CHECK (("verified_xp_runs"."completed_at" is null and "verified_xp_runs"."xp" is null)
    or ("verified_xp_runs"."completed_at" >= "verified_xp_runs"."opened_at" and "verified_xp_runs"."completed_at" is not null and "verified_xp_runs"."xp" is not null and "verified_xp_runs"."xp" between 0 and 30))
);
--> statement-breakpoint
ALTER TABLE "verified_xp_choices" ADD CONSTRAINT "verified_xp_choices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verified_xp_runs" ADD CONSTRAINT "verified_xp_runs_grant_verified_xp_choices_revision_fk" FOREIGN KEY ("grant") REFERENCES "public"."verified_xp_choices"("revision") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "verified_xp_runs_grant_opened" ON "verified_xp_runs" USING btree ("grant","opened_at");--> statement-breakpoint
CREATE INDEX "verified_xp_runs_opened" ON "verified_xp_runs" USING btree ("opened_at");