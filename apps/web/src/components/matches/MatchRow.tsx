// One match in a list (S3c §3.3): time or FT, both pairs in their colours, each set's score
// with the winner in bold, and the sync chips. Live matches open the scorer; others the detail.
import type { Team } from "@padel-coach-mgmt/scoring-engine";
import { Link } from "@tanstack/react-router";
import { MonitorSmartphoneIcon, TriangleAlertIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Chip, PairBar } from "@/components/courtside/bits";
import type { MatchListItem } from "@/hooks/useMatchList";
import { timeOf } from "@/lib/dates";
import { cn } from "@/lib/utils";

export function MatchRow({ item }: { item: MatchListItem }) {
  const { t, i18n } = useTranslation();
  const { match, status, state, pairNames, elsewhere, needsReview, minutes, when } = item;
  const winner = state.winner;
  const head =
    status === "finished"
      ? t("matches.ft")
      : status === "live"
        ? t("matches.live")
        : timeOf(when, i18n.language);
  const sub =
    status === "finished" && minutes !== null
      ? t("matches.minutes", { count: minutes })
      : (match.court ?? match.venue ?? "");
  const sets = (team: Team) =>
    state.sets.map((s) => (s.matchTieBreak ? s.matchTieBreak[team] : s.games[team])).join(" ");
  const weight = (team: Team) =>
    winner === team ? "font-bold" : winner ? "text-muted-foreground" : "font-semibold";

  return (
    <div data-testid="match-card" className="relative flex items-center gap-3 px-3.5 py-3">
      <span
        className={cn(
          "flex w-12 shrink-0 flex-col gap-0.5 font-bold text-xs",
          status === "live" && "text-success-text",
        )}
      >
        {head}
        <span className="truncate font-medium text-muted-foreground">{sub}</span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        {(["A", "B"] as const).map((team) => (
          <span
            key={team}
            className={cn("flex min-h-5 items-center gap-2 text-[15px]", weight(team))}
          >
            <PairBar team={team} className="h-4 self-center" />
            <span className="truncate">{pairNames[team]}</span>
          </span>
        ))}
        {(elsewhere || needsReview) && (
          <span className="relative z-10 flex flex-wrap gap-1.5">
            {needsReview ? (
              <Link
                to="/matches/$matchId/review"
                params={{ matchId: match.id }}
                className="rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
              >
                <Chip tone="danger" icon={TriangleAlertIcon}>
                  {t("home.needsReview")}
                </Chip>
              </Link>
            ) : (
              <Chip tone="neutral" icon={MonitorSmartphoneIcon}>
                {t("home.elsewhere")}
              </Chip>
            )}
          </span>
        )}
      </span>
      {status !== "scheduled" && (
        <span className="flex shrink-0 flex-col gap-1.5 text-right font-display text-base tabular-nums tracking-[0.12em]">
          {(["A", "B"] as const).map((team) => (
            <span key={team} className={cn("min-h-5", weight(team))}>
              {sets(team)}
            </span>
          ))}
        </span>
      )}
      <Link
        to={status === "live" ? "/matches/$matchId" : "/matches/$matchId/details"}
        params={{ matchId: match.id }}
        aria-label={t(`matches.open.${status === "live" && elsewhere ? "watch" : status}`, {
          a: pairNames.A,
          b: pairNames.B,
        })}
        className="absolute inset-0 outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-inset"
      />
    </div>
  );
}
