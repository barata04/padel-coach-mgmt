CREATE TABLE "match_summaries" (
	"match_id" text NOT NULL,
	"scope" text NOT NULL,
	"set_index" integer,
	"based_on_seq" integer NOT NULL,
	"data" jsonb NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "match_summaries_key" UNIQUE NULLS NOT DISTINCT("match_id","scope","set_index"),
	CONSTRAINT "match_summaries_scope" CHECK ("match_summaries"."scope" in ('set', 'match'))
);
--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "capture_level" text DEFAULT 'L1' NOT NULL;--> statement-breakpoint
ALTER TABLE "match_summaries" ADD CONSTRAINT "match_summaries_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE no action ON UPDATE no action;