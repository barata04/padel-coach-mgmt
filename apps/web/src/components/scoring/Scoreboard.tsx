// The scorer's scoreboard, dark in every theme (S3c D1): each pair's colour bar, names with the
// server dot, the games of each set and the current point, lime for the pair ahead. A points
// race (S8 D11) shows each pair's points and "12 – 9 · 21 to play" instead of games and sets.
import type { MatchState, PlayerRef, Team } from "@padel-coach-mgmt/scoring-engine";
import { useTranslation } from "react-i18next";
import { pairOf, teamOf } from "@/domain/match";
import { cn } from "@/lib/utils";

const TEAMS: readonly Team[] = ["A", "B"];

export function Scoreboard({
  state,
  names,
  place,
}: {
  state: MatchState;
  names: Record<PlayerRef, string>;
  /** Venue and court, shown beside the set number. */
  place?: string;
}) {
  const { t } = useTranslation();
  const serving = state.status === "in_progress" ? state.server : null;
  const race = state.format.race;
  const raceScore = state.sets[0]?.games ?? { A: 0, B: 0 };
  const { pointsA, pointsB } = race ? { pointsA: raceScore.A, pointsB: raceScore.B } : state.game;
  const ahead: Team | null = pointsA > pointsB ? "A" : pointsB > pointsA ? "B" : null;
  return (
    <section
      aria-label={t("score.scoreboard")}
      className="flex flex-col gap-1 px-4 pt-3 pb-4 [@media(max-height:500px)]:pt-1 [@media(max-height:500px)]:pb-2"
    >
      <StatusLine state={state} names={names} place={place} />
      <table className="w-full border-separate border-spacing-y-1">
        <tbody>
          {TEAMS.map((team) => (
            <tr
              key={team}
              data-testid={`row-${team}`}
              className="h-14 [@media(max-height:500px)]:h-11"
            >
              <th scope="row" className="w-full max-w-0 text-left font-normal">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "h-10 w-[5px] shrink-0 rounded-full [@media(max-height:500px)]:h-8",
                      team === "A" ? "bg-night-pair-a" : "bg-pair-b",
                    )}
                  />
                  <div className="flex min-w-0 items-center gap-1 font-bold text-lg [@media(max-height:500px)]:text-base">
                    {pairOf(team).map((p, i) => (
                      <span key={p} className="flex min-w-0 items-center gap-1.5">
                        {i === 1 && (
                          <span aria-hidden="true" className="text-night-muted">
                            /
                          </span>
                        )}
                        <span className={cn("truncate", serving !== p && "font-semibold")}>
                          {names[p]}
                        </span>
                        {serving === p && (
                          <>
                            <span
                              aria-hidden="true"
                              data-testid="serving-dot"
                              className="size-2.5 shrink-0 rounded-full bg-lime"
                            />
                            <span className="sr-only">{t("score.serving")}</span>
                          </>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              </th>
              {!race &&
                state.sets.map((set, i) => (
                  <td
                    // biome-ignore lint/suspicious/noArrayIndexKey: sets are positional
                    key={i}
                    data-testid={`set-${i}-${team}`}
                    className={cn(
                      "w-8 min-w-8 text-center font-bold font-display text-[22px] tabular-nums [@media(max-height:500px)]:text-lg",
                      set.winner && set.winner !== team && "font-medium text-night-muted",
                    )}
                  >
                    {set.matchTieBreak ? set.matchTieBreak[team] : set.games[team]}
                  </td>
                ))}
              <td className="w-16 min-w-16 pl-2">
                <span
                  data-testid={`points-${team}`}
                  className={cn(
                    "grid h-[52px] place-items-center rounded-xl bg-night-raised font-bold font-display text-3xl tabular-nums [@media(max-height:500px)]:h-10 [@media(max-height:500px)]:text-2xl",
                    ahead === team && "text-lime",
                  )}
                >
                  {race
                    ? raceScore[team]
                    : state.status === "finished"
                      ? ""
                      : state.game.display[team]}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function StatusLine({
  state,
  names,
  place,
}: {
  state: MatchState;
  names: Record<PlayerRef, string>;
  place?: string | undefined;
}) {
  const { t } = useTranslation();
  const pair = (team: Team) => `${names[`${team}1`]} / ${names[`${team}2`]}`;
  const { flags } = state;
  const badges: string[] = [];
  const live = state.status === "in_progress";
  if (live && flags.isDecisivePoint) {
    badges.push(
      t(state.format.deuceMode === "star_point" ? "score.starPoint" : "score.goldenPoint"),
    );
  }
  const flagged = (key: "isMatchPoint" | "isSetPoint" | "isBreakPoint", label: string) => {
    const teams = flags[key];
    if (teams.length === 1 && teams[0]) badges.push(`${label} · ${pair(teams[0])}`);
    else if (teams.length === 2) badges.push(label);
  };
  if (live) {
    flagged("isMatchPoint", t("score.matchPoint"));
    if (flags.isMatchPoint.length === 0) flagged("isSetPoint", t("score.setPoint"));
    flagged("isBreakPoint", t("score.breakPoint"));
  }
  const sideA = state.sides?.A;
  const setNo = Math.max(1, state.sets.length);
  return (
    <div className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1" aria-live="polite">
      <span
        className="font-semibold text-night-muted text-xs uppercase tracking-wider"
        data-testid={state.format.race ? "race-line" : undefined}
      >
        {state.format.race
          ? t("score.raceLine", {
              a: state.sets[0]?.games.A ?? 0,
              b: state.sets[0]?.games.B ?? 0,
              total: state.format.race.totalPoints,
            })
          : t("score.setN", { n: setNo })}
        {place ? ` · ${place}` : ""}
      </span>
      {live && state.isMatchTieBreak && (
        <span className="rounded-full bg-night-raised px-2.5 py-1 font-bold text-lime text-xs uppercase">
          {t("score.matchTieBreak")}
        </span>
      )}
      {live && state.isTieBreak && !state.isMatchTieBreak && (
        <span className="rounded-full bg-night-raised px-2.5 py-1 font-bold text-lime text-xs uppercase">
          {t("score.tieBreak")}
        </span>
      )}
      {badges.map((b) => (
        <span
          key={b}
          data-testid="pressure"
          className="rounded-full bg-lime px-2.5 py-1 font-extrabold text-on-lime text-xs uppercase"
        >
          {b}
        </span>
      ))}
      {live && sideA && (
        <span className="ml-auto text-night-muted text-xs" data-testid="sides">
          {t("score.sidesLine", { pair: pair("A"), side: t(`sides.${sideA}`) })}
        </span>
      )}
      {live && state.server && (
        <span className="sr-only">
          {t("score.serverIs", { name: names[state.server], team: teamOf(state.server) })}
        </span>
      )}
    </div>
  );
}
