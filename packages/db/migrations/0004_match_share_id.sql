ALTER TABLE "matches" ADD COLUMN "share_id" text;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_share_id_unique" UNIQUE("share_id");