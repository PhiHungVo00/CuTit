CREATE TABLE "admin_runtime_settings" (
	"id" integer PRIMARY KEY NOT NULL,
	"overrides" jsonb NOT NULL,
	CONSTRAINT "admin_runtime_settings_singleton_ck" CHECK ("admin_runtime_settings"."id" = 1)
);
