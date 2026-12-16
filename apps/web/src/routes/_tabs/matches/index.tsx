// All matches (S3c §3.3): a day strip centred on today, the filters All, Live, Upcoming and
// Results, and a search by player name. Filters live in the URL so Back keeps them.
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { PlusIcon, SearchIcon } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { ListCard, PageTitle, Section } from "@/components/courtside/bits";
import { MatchRow } from "@/components/matches/MatchRow";
import { Button } from "@/components/ui/button";
import type { MatchStatus } from "@/domain/match";
import { sameDay } from "@/domain/stats";
import { useLeaseWatch } from "@/hooks/useLeaseWatch";
import { type MatchListItem, useMatchList } from "@/hooks/useMatchList";
import { addDays, dayKey, fromDayKey, shortDate, startOfDay, weekdayShort } from "@/lib/dates";
import { cn } from "@/lib/utils";

const FILTERS = ["all", "live", "upcoming", "results"] as const;
type Filter = (typeof FILTERS)[number];
const STATUS_OF: Record<Exclude<Filter, "all">, MatchStatus> = {
  live: "live",
  upcoming: "scheduled",
  results: "finished",
};

interface MatchesSearch {
  filter?: Filter;
  day?: string;
  q?: string;
}

export const Route = createFileRoute("/_tabs/matches/")({
  validateSearch: (s: Record<string, unknown>): MatchesSearch => ({
    ...(FILTERS.includes(s.filter as Filter) && s.filter !== "all"
      ? { filter: s.filter as Filter }
      : {}),
    ...(typeof s.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s.day) ? { day: s.day } : {}),
    ...(typeof s.q === "string" && s.q ? { q: s.q } : {}),
  }),
  component: Matches,
});

function Matches() {
  const { t, i18n } = useTranslation();
  const search: MatchesSearch = Route.useSearch();
  const { filter = "all", day, q = "" } = search;
  const navigate = useNavigate({ from: Route.fullPath });
  const matches = useMatchList();
  const followed = (matches ?? []).filter((m) => m.status === "live" && m.elsewhere);
  const today = useMemo(() => startOfDay(new Date()), []);
  const days = useMemo(() => [-3, -2, -1, 0, 1, 2, 3].map((n) => addDays(today, n)), [today]);
  const set = (patch: Partial<MatchesSearch>) => {
    const next: MatchesSearch = {
      ...(filter !== "all" ? { filter } : {}),
      ...(day ? { day } : {}),
      ...(q ? { q } : {}),
      ...patch,
    };
    void navigate({ search: next, replace: true });
  };

  const groups = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase();
    const chosen = day ? fromDayKey(day) : null;
    const shown = (matches ?? []).filter(
      (m) =>
        (filter === "all" || m.status === STATUS_OF[filter]) &&
        (!chosen || sameDay(new Date(m.when), chosen)) &&
        (!needle || `${m.pairNames.A} ${m.pairNames.B}`.toLocaleLowerCase().includes(needle)),
    );
    const byDay = new Map<string, MatchListItem[]>();
    for (const m of [...shown].sort((a, b) => b.when.localeCompare(a.when))) {
      const key = dayKey(new Date(m.when));
      byDay.set(key, [...(byDay.get(key) ?? []), m]);
    }
    return [...byDay.entries()];
  }, [matches, filter, day, q]);

  const dayTitle = (key: string) => {
    const d = fromDayKey(key);
    if (sameDay(d, today)) return t("matches.today");
    if (sameDay(d, addDays(today, -1))) return t("matches.yesterday");
    if (sameDay(d, addDays(today, 1))) return t("matches.tomorrow");
    return shortDate(d, i18n.language);
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col">
      {followed.map((m) => (
        <FollowLive key={m.match.id} matchId={m.match.id} />
      ))}
      <header className="flex flex-col gap-3 border-b bg-card px-4 pt-4 pb-3 xl:border-0 xl:bg-transparent xl:px-8 xl:pt-7">
        <div className="flex items-center gap-2">
          <PageTitle className="flex-1">{t("matches.title")}</PageTitle>
          <Button asChild variant="lime" size="icon" className="xl:hidden">
            <Link to="/matches/new" aria-label={t("home.newMatch")}>
              <PlusIcon />
            </Link>
          </Button>
        </div>
        <label className="flex h-11 items-center gap-2 rounded-xl bg-background px-3 text-muted-foreground focus-within:ring-[3px] focus-within:ring-ring/50">
          <SearchIcon className="size-4 shrink-0" aria-hidden="true" />
          <input
            type="search"
            aria-label={t("matches.search")}
            placeholder={t("matches.search")}
            value={q}
            onChange={(e) => set({ q: e.target.value || undefined })}
            className="min-w-0 flex-1 bg-transparent text-base text-foreground outline-none"
          />
        </label>
        <div
          role="radiogroup"
          aria-label={t("matches.filter")}
          className="grid grid-cols-4 gap-1 rounded-2xl bg-raised p-1"
        >
          {FILTERS.map((f) => (
            // biome-ignore lint/a11y/useSemanticElements: a segmented control, styled as one
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={filter === f}
              onClick={() => set({ filter: f === "all" ? undefined : f })}
              className={cn(
                "h-11 rounded-xl font-bold text-muted-foreground text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring",
                filter === f && "bg-card text-foreground shadow-sm",
              )}
            >
              {t(`matches.filters.${f}`)}
            </button>
          ))}
        </div>
        <fieldset className="grid grid-cols-7 gap-1">
          <legend className="sr-only">{t("matches.days")}</legend>
          {days.map((d) => {
            const key = dayKey(d);
            const on = day === key;
            const isToday = sameDay(d, today);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                aria-label={dayTitle(key)}
                onClick={() => set({ day: on ? undefined : key })}
                className={cn(
                  "flex h-14 flex-col items-center justify-center gap-px rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring",
                  on
                    ? "bg-primary text-primary-foreground"
                    : isToday
                      ? "bg-lime text-on-lime"
                      : "bg-raised",
                )}
              >
                <span className="font-semibold text-[11px] opacity-80">
                  {weekdayShort(d, i18n.language)}
                </span>
                <span className="font-bold font-display text-[17px] tabular-nums">
                  {d.getDate()}
                </span>
              </button>
            );
          })}
        </fieldset>
      </header>
      <div className="flex flex-col gap-4 px-4 py-4 xl:px-8">
        {matches && groups.length === 0 && (
          <p className="rounded-2xl border bg-card p-4 text-muted-foreground">
            {matches.length === 0 ? t("home.empty") : t("matches.none")}
          </p>
        )}
        {groups.map(([key, items]) => (
          <Section key={key} title={dayTitle(key)} headingId={`h-day-${key}`}>
            <ListCard>
              {items.map((m) => (
                <MatchRow key={m.match.id} item={m} />
              ))}
            </ListCard>
          </Section>
        ))}
      </div>
    </div>
  );
}

/** Keeps a match scored on another device moving in the list (S5 §2: the owner's stream). */
function FollowLive({ matchId }: { matchId: string }) {
  useLeaseWatch(matchId, "watching");
  return null;
}
