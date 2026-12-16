// The Americano and Mexicano leaderboard (S8 D12): points won, then the difference, then wins,
// then head to head. A rested round counts the average of the player's other rounds (D14).
import { useTranslation } from "react-i18next";
import type { TournamentView } from "@/domain/tournament";
import { cn } from "@/lib/utils";

const signed = (n: number) => {
  const r = Math.round(n * 10) / 10;
  return r > 0 ? `+${r}` : String(r);
};

export function Leaderboard({ view }: { view: TournamentView }) {
  const { t } = useTranslation();
  const rows = view.tour.leaderboard();
  const finished = view.championName() !== null;
  return (
    // Scrolls sideways on narrow screens: focusable so keyboards can scroll it too.
    <section
      aria-label={t("tournaments.tabs.leaderboard")}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be focusable
      tabIndex={0}
      className="overflow-x-auto rounded-2xl border bg-card outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
    >
      <table className="w-full text-sm tabular-nums" data-testid="leaderboard">
        <caption className="sr-only">{t("tournaments.tabs.leaderboard")}</caption>
        <thead className="text-muted-foreground text-xs">
          <tr>
            <th scope="col" className="px-3 py-2 text-left">
              #
            </th>
            <th scope="col" className="py-2 text-left">
              {t("tournaments.cols.player")}
            </th>
            <th scope="col" className="px-1.5 py-2" title={t("tournaments.cols.playedLong")}>
              {t("tournaments.cols.played")}
            </th>
            <th scope="col" className="px-1.5 py-2" title={t("tournaments.cols.wonLong")}>
              {t("tournaments.cols.won")}
            </th>
            <th scope="col" className="px-1.5 py-2" title={t("tournaments.cols.pointsLong")}>
              {t("tournaments.cols.points")}
            </th>
            <th scope="col" className="px-3 py-2" title={t("tournaments.cols.diffLong")}>
              {t("tournaments.cols.diff")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.playerId} className={cn("border-t", finished && i === 0 && "bg-lime/15")}>
              <td className="px-3 py-2.5 font-semibold">{i + 1}</td>
              <td className="py-2.5">
                {view.playerName(r.playerId)}
                {r.rested > 0 && (
                  <span className="ml-1.5 text-muted-foreground text-xs">
                    {t("tournaments.rested", { count: r.rested })}
                  </span>
                )}
              </td>
              <td className="px-1.5 text-center">{r.played}</td>
              <td className="px-1.5 text-center">{r.won}</td>
              <td className="px-1.5 text-center font-semibold">{r.points}</td>
              <td className="px-3 text-center">{signed(r.points - r.against)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
