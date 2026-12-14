CREATE TABLE "friend_challenges" (
	"friendship_id" uuid PRIMARY KEY NOT NULL,
	"round_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"invited_by_a" boolean NOT NULL,
	"status" text NOT NULL,
	"version" integer NOT NULL,
	"questions" jsonb NOT NULL,
	"score_a" integer,
	"score_b" integer,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "friend_challenge_state_ck" CHECK ("friend_challenges"."status" in ('invited', 'accepted', 'closed')),
	CONSTRAINT "friend_challenge_scores_ck" CHECK (("friend_challenges"."score_a" between 0 and 5) and ("friend_challenges"."score_b" between 0 and 5)),
	CONSTRAINT "friend_challenge_privacy_ck" CHECK ("friend_challenges"."status" = 'accepted' or ("friend_challenges"."score_a" is null and "friend_challenges"."score_b" is null))
);
--> statement-breakpoint
ALTER TABLE "friend_challenges" ADD CONSTRAINT "friend_challenges_friendship_id_friendships_id_fk" FOREIGN KEY ("friendship_id") REFERENCES "public"."friendships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "friend_challenges_expires_idx" ON "friend_challenges" USING btree ("expires_at");