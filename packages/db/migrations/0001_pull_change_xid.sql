ALTER TABLE "matches" ADD COLUMN "change_xid" "xid8" DEFAULT pg_current_xact_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "change_xid" "xid8" DEFAULT pg_current_xact_id() NOT NULL;--> statement-breakpoint
CREATE INDEX "matches_owner_change_idx" ON "matches" USING btree ("owner_id","change_xid","id");--> statement-breakpoint
CREATE INDEX "players_owner_change_idx" ON "players" USING btree ("owner_id","change_xid","id");