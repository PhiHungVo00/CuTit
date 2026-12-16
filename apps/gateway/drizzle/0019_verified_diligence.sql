CREATE TABLE "diligence_choices" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"revision" uuid NOT NULL,
	"granted_at" timestamp with time zone,
	"policy" text NOT NULL,
	CONSTRAINT "diligence_choices_revision_unique" UNIQUE("revision")
);
--> statement-breakpoint
CREATE TABLE "diligence_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"grant" uuid NOT NULL,
	"kind" text NOT NULL,
	"target" text NOT NULL,
	"dialect" text NOT NULL,
	"version" integer NOT NULL,
	"opened_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	"xp" integer,
	CONSTRAINT "diligence_runs_result" CHECK (("diligence_runs"."completed_at" is null and "diligence_runs"."xp" is null)
    or ("diligence_runs"."completed_at" >= "diligence_runs"."opened_at" and "diligence_runs"."completed_at" is not null and "diligence_runs"."xp" is not null and "diligence_runs"."xp" between 0 and 30))
);
--> statement-breakpoint
ALTER TABLE "diligence_choices" ADD CONSTRAINT "diligence_choices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diligence_runs" ADD CONSTRAINT "diligence_runs_grant_diligence_choices_revision_fk" FOREIGN KEY ("grant") REFERENCES "public"."diligence_choices"("revision") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "diligence_runs_grant_opened" ON "diligence_runs" USING btree ("grant","opened_at");--> statement-breakpoint
CREATE INDEX "diligence_runs_opened" ON "diligence_runs" USING btree ("opened_at");