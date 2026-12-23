ALTER TABLE "users" ADD COLUMN "locked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "locked_reason" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "locked_by" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_locked_by_admin_accounts_id_fk" FOREIGN KEY ("locked_by") REFERENCES "public"."admin_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_locked_ck" CHECK (("users"."locked_at" is null) = ("users"."locked_reason" is null) and ("users"."locked_reason" is null or char_length("users"."locked_reason") between 3 and 500));