// Home (S3c D4): the live match, today's matches, this month against the last, and the latest
// results. Everything is worked out from the matches on this device.
import type { Team } from "@padel-coach-mgmt/scoring-engine";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Initials, ListCard, PageTitle, Section, StatTile } from "@/components/courtside/bits";
import { MatchRow } from "@/components/matches/MatchRow";
import { SyncStatus } from "@/components/sync/SyncStatus";
import { Button } from "@/components/ui/button";
import { currentPoints } from "@/domain/format";
import { monthCounts } from "@/domain/stats";
import { liveMatchOf } from "@/hooks/useLiveMatch";
import { type MatchListItem, useMatchList } from "@/hooks/useMatchList";
import { authClient } from "@/lib/auth-client";
import { addDays, longDate, monthName, shortDate, startOfDay } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_tabs/")({
  component: Home,
});

function Home() {
  const { t, i18n } = useTranslation();
  const matches = useMatchList();
  const live = liveMatchOf(matches);
  const session = authClient.useSession();
  const now = useMemo(() => new Date(), []);
  const name = session.data?.user.name || session.data?.user.email || "";

  const today = useMemo(() => {
    const end = addDays(startOfDay(now), 1).getTime();
    return (matches ?? [])
      .filter((m) => m.status === "scheduled" && Date.parse(m.when) < end)
      .sort((a, b) => a.when.localeCompare(b.when));
  }, [matches, now]);
  const results = (matches ?? []).filter((m) => m.status === "finished").slice(0, 5);
  const counts = useMemo(
    () =>
      monthCounts(
        (matches ?? []).map((m) => m.facts),
        now,
      ),
    [matches, now],
  );
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col">
      <header className="flex items-center gap-3 px-4 pt-3 pb-1 xl:px-8 xl:pt-7">
        <Link
          to="/profile"
          aria-label={t("tabs.profile")}
          className="rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring xl:hidden"
        >
          <Initials name={name} className="bg-night text-lime" />
        </Link>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-h-8 items-center gap-2 font-medium text-[13px] text-muted-foreground">
            <span className="xl:hidden">{shortDate(now, i18n.language)}</span>
            <span className="hidden xl:inline">{longDate(now, i18n.language)}</span>
            <span className="xl:hidden">
              <SyncStatus compact />
            </span>
          </span>
          <PageTitle>{t("home.title")}</PageTitle>
        </div>
        <Button
          asChild
          variant="lime"
          size="icon"
          className="size-12 [&_svg:not([class*='size-'])]:size-6 xl:hidden"
        >
          <Link to="/matches/new" aria-label={t("home.newMatch")}>
            <PlusIcon />
          </Link>
        </Button>
      </header>

      <div className="flex flex-col gap-5 px-4 pt-2 pb-6 xl:px-8">
        {matches?.length === 0 && <FirstRun />}
        {live && <LiveCard live={live} />}

        {matches && matches.length > 0 && (
          <Section
            title={monthName(now, i18n.language)}
            headingId="h-month"
            aside={
              <span className="text-[13px] text-muted-foreground">
                {t("home.vsMonth", { month: monthName(lastMonth, i18n.language) })}
              </span>
            }
          >
            <div className="grid grid-cols-3 gap-2 md:gap-3">
              {(["matches", "points", "players"] as const).map((k) => (
                <StatTile
                  key={k}
                  testId={`count-${k}`}
                  label={t(`home.count.${k}`)}
                  value={counts.current[k]}
                  note={<Delta now={counts.current[k]} before={counts.previous[k]} />}
                />
              ))}
            </div>
          </Section>
        )}

        <div className="grid gap-5 lg:grid-cols-2">
          {today.length > 0 && (
            <Section title={t("home.today")} headingId="h-today" aside={<AllMatches />}>
              <ListCard>
                {today.map((m) => (
                  <MatchRow key={m.match.id} item={m} />
                ))}
              </ListCard>
            </Section>
          )}
          {results.length > 0 && (
            <Section
              title={t("home.results")}
              headingId="h-results"
              aside={today.length === 0 ? <AllMatches /> : undefined}
            >
              <ListCard>
                {results.map((m) => (
                  <MatchRow key={m.match.id} item={m} />
                ))}
              </ListCard>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}

function AllMatches() {
  const { t } = useTranslation();
  return (
    <Link to="/matches" className="font-semibold text-pair-a-text text-sm hover:underline">
      {t("home.allMatches")}
    </Link>
  );
}

/** The change against last month, in words as well as a sign. */
function Delta({ now, before }: { now: number; before: number }) {
  const { t } = useTranslation();
  const d = now - before;
  if (d === 0) return <span className="text-muted-foreground">{t("home.same")}</span>;
  return (
    <span className={d > 0 ? "text-success-text" : "text-muted-foreground"}>
      {d > 0 ? `▲ ${d}` : `▼ ${-d}`}
      <span className="sr-only"> {t(d > 0 ? "home.more" : "home.fewer")}</span>
    </span>
  );
}

function FirstRun() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-start gap-3 rounded-3xl bg-night p-5 text-night-text dark:ring-1 dark:ring-border">
      <h2 className="font-bold font-display text-2xl">{t("home.welcome")}</h2>
      <p className="text-night-muted">{t("home.empty")}</p>
      <Button asChild variant="lime" size="touch">
        <Link to="/matches/new">
          <PlusIcon />
          {t("home.newMatch")}
        </Link>
      </Button>
    </div>
  );
}

/** The live match, as in the design: sets and the current game for each pair. */
function LiveCard({ live }: { live: MatchListItem }) {
  const { t } = useTranslation();
  const { match, state, pairNames, elsewhere } = live;
  const setNo = state.sets.length;
  const leader: Team | null =
    state.game.pointsA > state.game.pointsB
      ? "A"
      : state.game.pointsB > state.game.pointsA
        ? "B"
        : null;
  return (
    <Link
      to="/matches/$matchId"
      params={{ matchId: match.id }}
      data-testid="live-card"
      className="flex flex-col gap-3 rounded-3xl bg-night p-4 text-night-text outline-none dark:ring-1 dark:ring-border focus-visible:ring-[3px] focus-visible:ring-ring"
    >
      <span className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 font-bold text-lime text-xs uppercase tracking-wider">
          <span aria-hidden="true" className="size-2 rounded-full bg-lime" />
          {t("home.liveSet", { set: setNo })}
          {match.court ? ` · ${match.court}` : ""}
        </span>
        <span className="font-semibold text-lime text-sm">
          {t(elsewhere ? "live.view" : "live.score")} ›
        </span>
      </span>
      <span
        className="grid grid-cols-[minmax(0,1fr)_repeat(var(--sets),1.5rem)_3rem] items-center gap-x-2.5 gap-y-2 font-display"
        style={{ "--sets": setNo } as React.CSSProperties}
      >
        {(["A", "B"] as const).map((team) => (
          <span key={team} className="contents">
            <span className="flex min-w-0 items-center gap-2 font-sans font-semibold text-base">
              <span
                aria-hidden="true"
                className={cn(
                  "h-5 w-1 shrink-0 rounded-sm",
                  team === "A" ? "bg-night-pair-a" : "bg-pair-b",
                )}
              />
              <span className="truncate">{pairNames[team]}</span>
            </span>
            {state.sets.map((s, i) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: sets are positional
                key={i}
                className={cn(
                  "text-center font-semibold text-lg tabular-nums",
                  s.winner && s.winner !== team && "text-night-muted",
                )}
              >
                {s.matchTieBreak ? s.matchTieBreak[team] : s.games[team]}
              </span>
            ))}
            <span
              className={cn(
                "grid h-9 place-items-center rounded-lg bg-night-raised font-bold text-xl tabular-nums",
                leader === team && "text-lime",
              )}
            >
              {currentPoints(state)[team]}
            </span>
          </span>
        ))}
      </span>
    </Link>
  );
}
