CREATE TABLE "tournaments" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"format" text NOT NULL,
	"match_format" jsonb NOT NULL,
	"starts_on" date,
	"ends_on" date,
	"venue" text,
	"courts" jsonb NOT NULL,
	"status" text NOT NULL,
	"draw" jsonb,
	"share_id" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"change_xid" "xid8" DEFAULT pg_current_xact_id() NOT NULL,
	CONSTRAINT "tournaments_share_id_unique" UNIQUE("share_id")
);
--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "tournament_id" text;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "fixture_id" text;--> statement-breakpoint
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tournaments_owner_change_idx" ON "tournaments" USING btree ("owner_id","change_xid","id");--> statement-breakpoint
CREATE INDEX "matches_tournament_idx" ON "matches" USING btree ("tournament_id");