CREATE TABLE "profile_chibis" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"design" text NOT NULL,
	CONSTRAINT "profile_chibis_design_ck" CHECK ("profile_chibis"."design" ~ '^[0-7][0-3][0-4][0-2][0-3][01]{3}$')
);
--> statement-breakpoint
ALTER TABLE "private_event_sharing" DROP CONSTRAINT "private_event_sharing_choice_ck";--> statement-breakpoint
ALTER TABLE "profile_chibis" ADD CONSTRAINT "profile_chibis_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private_event_sharing" ADD CONSTRAINT "private_event_sharing_choice_v3_ck" CHECK ((
    ("private_event_sharing"."chibi" IS NULL AND "private_event_sharing"."grant" IS NULL) OR
    ("private_event_sharing"."chibi" IS NOT NULL AND "private_event_sharing"."chibi" IN ('bob','braids','pony','hat','profile')
      AND "private_event_sharing"."grant" IS NOT NULL AND "private_event_sharing"."grant" ~ '^[0-9a-f]{64}$')
  ));