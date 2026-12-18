CREATE TABLE "diligence_days" (
	"revision" uuid NOT NULL,
	"date" date NOT NULL,
	"a_done" boolean DEFAULT false NOT NULL,
	"b_done" boolean DEFAULT false NOT NULL,
	CONSTRAINT "diligence_days_revision_date_pk" PRIMARY KEY("revision","date")
);
--> statement-breakpoint
CREATE TABLE "diligence_pairs" (
	"friendship_id" uuid PRIMARY KEY NOT NULL,
	"revision" uuid NOT NULL,
	"invited_by_a" boolean NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"last_shared_day" date,
	"shared_days" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "diligence_pairs_revision_unique" UNIQUE("revision")
);
--> statement-breakpoint
CREATE TABLE "diligence_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"revisions" uuid[] NOT NULL,
	"target" text NOT NULL,
	"dialect" text NOT NULL,
	"version" integer NOT NULL,
	"opened_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	"recorded" boolean,
	CONSTRAINT "diligence_runs_result" CHECK (("diligence_runs"."completed_at" is null and "diligence_runs"."recorded" is null)
    or ("diligence_runs"."completed_at" >= "diligence_runs"."opened_at" and "diligence_runs"."completed_at" is not null and "diligence_runs"."recorded" is not null))
);
--> statement-breakpoint
ALTER TABLE "diligence_days" ADD CONSTRAINT "diligence_days_revision_diligence_pairs_revision_fk" FOREIGN KEY ("revision") REFERENCES "public"."diligence_pairs"("revision") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diligence_pairs" ADD CONSTRAINT "diligence_pairs_friendship_id_friendships_id_fk" FOREIGN KEY ("friendship_id") REFERENCES "public"."friendships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diligence_runs" ADD CONSTRAINT "diligence_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "diligence_days_date" ON "diligence_days" USING btree ("date");--> statement-breakpoint
CREATE INDEX "diligence_runs_user_opened" ON "diligence_runs" USING btree ("user_id","opened_at");--> statement-breakpoint
CREATE INDEX "diligence_runs_opened" ON "diligence_runs" USING btree ("opened_at");