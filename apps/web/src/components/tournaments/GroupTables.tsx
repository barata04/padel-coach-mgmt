// Group standings with the S8 D4 tie-breaks; the places that go through are marked in words.
import type { Group } from "@padel-coach-mgmt/tournaments";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Section } from "@/components/courtside/bits";
import type { TournamentView } from "@/domain/tournament";
import { cn } from "@/lib/utils";

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

export function GroupTables({
  view,
  action,
}: {
  view: TournamentView;
  /** An owner's action under a group, e.g. recording a draw by lot. */
  action?: (g: Group) => ReactNode;
}) {
  const { t } = useTranslation();
  const qpg = view.draw.qualifiersPerGroup;
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {view.draw.groups.map((g) => {
        const rows = view.tour.standings(g.id);
        const complete = view.tour.groupComplete(g.id);
        return (
          <Section
            key={g.id}
            title={
              view.draw.groups.length > 1
                ? t("tournaments.group", { name: g.name })
                : t("tournaments.standings")
            }
          >
            {/* Scrolls sideways on narrow screens: focusable so keyboards can scroll it too. */}
            <section
              aria-label={t("tournaments.standingsOf", { name: g.name })}
              // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be focusable
              tabIndex={0}
              className="overflow-x-auto rounded-2xl border bg-card outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
            >
              <table className="w-full text-sm tabular-nums" data-testid={`standings-${g.name}`}>
                <caption className="sr-only">
                  {t("tournaments.standingsOf", { name: g.name })}
                </caption>
                <thead className="text-muted-foreground text-xs">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-left">
                      #
                    </th>
                    <th scope="col" className="py-2 text-left">
                      {t("tournaments.cols.pair")}
                    </th>
                    <th
                      scope="col"
                      className="px-1.5 py-2"
                      title={t("tournaments.cols.playedLong")}
                    >
                      {t("tournaments.cols.played")}
                    </th>
                    <th scope="col" className="px-1.5 py-2" title={t("tournaments.cols.wonLong")}>
                      {t("tournaments.cols.won")}
                    </th>
                    <th scope="col" className="px-1.5 py-2" title={t("tournaments.cols.setsLong")}>
                      {t("tournaments.cols.sets")}
                    </th>
                    <th scope="col" className="px-3 py-2" title={t("tournaments.cols.gamesLong")}>
                      {t("tournaments.cols.games")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => {
                    const through = i < qpg;
                    return (
                      <tr key={r.entryId} className={cn("border-t", through && "bg-lime/15")}>
                        <td className="px-3 py-2.5 font-semibold">{i + 1}</td>
                        <td className="py-2.5">
                          {view.entryName(r.entryId)}
                          {through && complete && (
                            <span className="ml-1.5 font-semibold text-success-text text-xs">
                              {t("tournaments.qualified")}
                            </span>
                          )}
                        </td>
                        <td className="px-1.5 text-center">{r.played}</td>
                        <td className="px-1.5 text-center font-semibold">{r.won}</td>
                        <td className="px-1.5 text-center">{signed(r.setsFor - r.setsAgainst)}</td>
                        <td className="px-3 text-center">{signed(r.gamesFor - r.gamesAgainst)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
            {action?.(g)}
          </Section>
        );
      })}
    </div>
  );
}
