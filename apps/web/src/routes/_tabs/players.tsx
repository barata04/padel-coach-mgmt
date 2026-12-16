// Players (S3c D2): search, filter members and guests, sort, and the stats from finished matches
// on this device. Tapping a player edits them; nothing derived is stored.
import { createFileRoute, Link } from "@tanstack/react-router";
import { PlusIcon, SearchIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Initials, ListCard, PageTitle } from "@/components/courtside/bits";
import { playerMeta } from "@/components/players/meta";
import { PlayerDialog } from "@/components/players/PlayerDialog";
import { NewMatchLink } from "@/components/shell/NewMatchLink";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import type { LocalPlayer } from "@/db/db";
import { type PlayerRow, usePlayers } from "@/hooks/usePlayers";
import { cn } from "@/lib/utils";

const FILTERS = ["all", "members", "guests"] as const;
const SORTS = ["winRate", "matches", "name"] as const;
type Sort = (typeof SORTS)[number];

export const Route = createFileRoute("/_tabs/players")({
  component: Players,
});

const byName = (a: PlayerRow, b: PlayerRow) =>
  a.player.displayName.localeCompare(b.player.displayName);
const SORTERS: Record<Sort, (a: PlayerRow, b: PlayerRow) => number> = {
  winRate: (a, b) => (b.stats?.winRate ?? -1) - (a.stats?.winRate ?? -1) || byName(a, b),
  matches: (a, b) => (b.stats?.played ?? 0) - (a.stats?.played ?? 0) || byName(a, b),
  name: byName,
};

function Players() {
  const { t } = useTranslation();
  const rows = usePlayers();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const [sort, setSort] = useState<Sort>("winRate");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<LocalPlayer | "new" | null>(null);

  const shown = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase();
    return (rows ?? [])
      .filter(
        ({ player: p }) =>
          (filter === "all" || (filter === "guests") === p.isGuest) &&
          (!needle || `${p.displayName} ${p.fullName ?? ""}`.toLocaleLowerCase().includes(needle)),
      )
      .sort(SORTERS[sort]);
  }, [rows, filter, sort, q]);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col">
      <header className="flex flex-col gap-3 border-b bg-card px-4 pt-4 pb-3 xl:border-0 xl:bg-transparent xl:px-8 xl:pt-7">
        <div className="flex items-center gap-2">
          <PageTitle className="flex-1">
            {t("players.title")}
            {rows && <span className="text-muted-foreground"> · {rows.length}</span>}
          </PageTitle>
          {/* One lime action per screen: here it is Add player (S3c §3.1). */}
          <NewMatchLink lime={false} />
          <Button variant="lime" size="lg" onClick={() => setEditing("new")}>
            <PlusIcon />
            {t("players.add")}
          </Button>
        </div>
        <label className="flex h-11 items-center gap-2 rounded-xl bg-background px-3 text-muted-foreground focus-within:ring-[3px] focus-within:ring-ring/50">
          <SearchIcon className="size-4 shrink-0" aria-hidden="true" />
          <input
            type="search"
            aria-label={t("players.search")}
            placeholder={t("players.search")}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-base text-foreground outline-none"
          />
        </label>
        <nav aria-label={t("career.more")} className="flex gap-2">
          <Link
            to="/teams"
            className="flex h-11 items-center rounded-full border bg-card px-4 font-semibold text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
          >
            {t("career.teams")}
          </Link>
          <Link
            to="/h2h"
            className="flex h-11 items-center rounded-full border bg-card px-4 font-semibold text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
          >
            {t("career.headToHead")}
          </Link>
        </nav>
        <div className="flex items-center gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                "h-11 rounded-full border px-3.5 font-semibold text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring",
                filter === f && "border-primary bg-primary text-primary-foreground",
              )}
            >
              {t(`players.filters.${f}`)}
            </button>
          ))}
          <label htmlFor="players-sort" className="sr-only">
            {t("players.sort")}
          </label>
          <NativeSelect
            id="players-sort"
            value={sort}
            onChange={(e) => setSort(e.target.value as Sort)}
            className="ml-auto w-auto rounded-full font-semibold text-sm"
          >
            {SORTS.map((s) => (
              <option key={s} value={s}>
                {t("players.sortBy", { sort: t(`players.sorts.${s}`) })}
              </option>
            ))}
          </NativeSelect>
        </div>
      </header>
      <div className="px-4 py-3 xl:px-8">
        {rows?.length === 0 && (
          <p className="rounded-2xl border bg-card p-4 text-muted-foreground">
            {t("players.empty")}
          </p>
        )}
        {shown.length > 0 && (
          <ListCard>
            {shown.map(({ player: p, stats }) => (
              <Link
                key={p.id}
                to="/players/$playerId"
                params={{ playerId: p.id }}
                data-testid="player-row"
                className="flex min-h-[68px] items-center gap-3 px-3.5 py-2.5 text-left outline-none hover:bg-raised/50 focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-inset"
              >
                <Initials name={p.fullName ?? p.displayName} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-center gap-1.5 font-bold text-[15px]">
                    <span className="truncate">{p.displayName}</span>
                    {p.isGuest && (
                      <span className="rounded-md bg-raised px-1.5 py-0.5 font-bold text-[11px] text-muted-foreground">
                        {t("players.guest")}
                      </span>
                    )}
                  </span>
                  <span className="truncate text-muted-foreground text-xs">
                    {playerMeta(t, p, stats ?? { played: 0, won: 0, winRate: null, form: [] })}
                  </span>
                </span>
                <span className="flex flex-col items-end gap-1">
                  <span className="font-bold font-display text-[17px] tabular-nums">
                    {stats?.winRate != null ? `${Math.round(stats.winRate * 100)}%` : "–"}
                  </span>
                  {stats && stats.form.length > 0 && (
                    <span className="flex gap-0.5">
                      <span className="sr-only">
                        {t("players.form", {
                          results: stats.form
                            .map((r) => t(r === "W" ? "players.won" : "players.lost"))
                            .join(", "),
                        })}
                      </span>
                      {stats.form.map((r, i) => (
                        <span
                          // biome-ignore lint/suspicious/noArrayIndexKey: results are positional
                          key={i}
                          aria-hidden="true"
                          className={cn(
                            "size-1.5 rounded-[2px]",
                            r === "W" ? "bg-success" : "bg-input",
                          )}
                        />
                      ))}
                    </span>
                  )}
                </span>
              </Link>
            ))}
          </ListCard>
        )}
      </div>
      <PlayerDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        player={editing === "new" || editing === null ? undefined : editing}
      />
    </div>
  );
}
