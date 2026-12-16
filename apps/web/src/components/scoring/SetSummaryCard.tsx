// The card at the end of a set (S6 D5): in the scoreboard's box, so never over the point buttons. It
// closes after 20 s or with the next point; the Stats tab keeps the same numbers.
import type { PairStats, Summary } from "@padel-coach-mgmt/analytics";
import type { PlayerRef, Team } from "@padel-coach-mgmt/scoring-engine";
import type { TFunction } from "i18next";
import { XIcon } from "lucide-react";
import { useEffect, useId } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { pairOf } from "@/domain/match";
import { percent } from "@/domain/report";

export const SET_CARD_MS = 20_000;

type T = TFunction;

/** The rows both the card and the Stats tab show, pair A then pair B. */
export function l1Rows(s: Summary, t: T): { label: string; A: string; B: string }[] {
  const row = (label: string, f: (p: PairStats) => string) => ({
    label,
    A: f(s.pairs.A),
    B: f(s.pairs.B),
  });
  const rows = [
    row(t("stats.pointsWon"), (p) => String(p.pointsWon)),
    row(t("stats.servicePointsWon"), (p) => percent(p.servicePointsWon, p.servicePoints)),
    row(t("stats.gamesHeld"), (p) => `${p.serviceGamesHeld}/${p.serviceGames}`),
    row(t("stats.breaks"), (p) => `${p.breakPointsWon}/${p.breakPoints}`),
    row(t("stats.longestRun"), (p) => String(p.longestRun)),
  ];
  if (s.decisivePoints > 0) {
    rows.push(row(t("stats.decisiveWon"), (p) => String(p.decisivePointsWon)));
  }
  if (s.pairs.A.tieBreakPointsWon + s.pairs.B.tieBreakPointsWon > 0) {
    rows.push(row(t("stats.tieBreakPoints"), (p) => String(p.tieBreakPointsWon)));
  }
  return rows;
}

/** The pair's player with the most winners, if any were tagged. */
export function topByWinners(s: Summary, team: Team): PlayerRef | null {
  const [a, b] = pairOf(team);
  const wa = s.players[a].winners;
  const wb = s.players[b].winners;
  if (wa + wb === 0) return null;
  return wa >= wb ? a : b;
}

export function SetSummaryCard({
  summary,
  names,
  onClose,
}: {
  summary: Summary;
  names: Record<PlayerRef, string>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  useEffect(() => {
    const timer = setTimeout(onClose, SET_CARD_MS);
    return () => clearTimeout(timer);
  }, [onClose]);
  const pair = (team: Team) => `${names[`${team}1`]} / ${names[`${team}2`]}`;
  const tagged = summary.annotated > 0;
  return (
    <section
      aria-labelledby={id}
      data-testid="set-card"
      className="absolute inset-0 z-20 overflow-y-auto bg-card px-4 py-3 text-card-foreground shadow-xl"
    >
      <div className="flex items-start justify-between gap-2">
        <h2 id={id} className="font-bold font-display text-xl">
          {t("stats.setTitle", {
            n: (summary.setIndex ?? 0) + 1,
            a: summary.score.A,
            b: summary.score.B,
          })}
        </h2>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label={t("common.close")}>
          <XIcon />
        </Button>
      </div>
      <table className="mt-2 w-full text-sm">
        <thead>
          <tr className="text-muted-foreground">
            <th scope="col" className="text-left font-normal">
              <span className="sr-only">{t("stats.stat")}</span>
            </th>
            <th scope="col" className="truncate px-1 text-right font-semibold">
              {pair("A")}
            </th>
            <th scope="col" className="truncate px-1 text-right font-semibold">
              {pair("B")}
            </th>
          </tr>
        </thead>
        <tbody>
          {l1Rows(summary, t).map((r) => (
            <tr key={r.label} className="border-border border-t">
              <th scope="row" className="py-1 text-left font-normal">
                {r.label}
              </th>
              <td className="px-1 text-right tabular-nums">{r.A}</td>
              <td className="px-1 text-right tabular-nums">{r.B}</td>
            </tr>
          ))}
          {tagged && (
            <>
              <tr className="border-border border-t">
                <th scope="row" className="py-1 text-left font-normal">
                  {t("stats.topWinners")}
                </th>
                {(["A", "B"] as const).map((team) => {
                  const p = topByWinners(summary, team);
                  return (
                    <td key={team} className="truncate px-1 text-right">
                      {p ? `${names[p]} (${summary.players[p].winners})` : "–"}
                    </td>
                  );
                })}
              </tr>
              <tr className="border-border border-t">
                <th scope="row" className="py-1 text-left font-normal">
                  {t("stats.errors")}
                </th>
                {(["A", "B"] as const).map((team) => (
                  <td key={team} className="px-1 text-right tabular-nums">
                    {summary.pairs[team].unforcedErrors + summary.pairs[team].forcedErrors}
                  </td>
                ))}
              </tr>
            </>
          )}
        </tbody>
      </table>
      {tagged && summary.annotated < summary.points && (
        <p className="mt-2 text-muted-foreground text-xs">
          {t("stats.partlyTagged", { n: summary.annotated, m: summary.points })}
        </p>
      )}
    </section>
  );
}
