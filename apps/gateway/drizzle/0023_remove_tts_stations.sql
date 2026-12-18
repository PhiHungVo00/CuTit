UPDATE "content_jobs"
SET "status" = 'failed',
    "error" = 'tts_station_removed',
    "locked_by" = NULL,
    "locked_until" = NULL,
    "updated_at" = now()
WHERE "kind" = 'tts' AND "status" IN ('queued', 'running');
--> statement-breakpoint
DROP TABLE "tts_stations";--> statement-breakpoint
ALTER TABLE "content_jobs" ADD CONSTRAINT "content_jobs_tts_inactive_ck" CHECK ("content_jobs"."kind" <> 'tts' or "content_jobs"."status" not in ('queued', 'running'));
