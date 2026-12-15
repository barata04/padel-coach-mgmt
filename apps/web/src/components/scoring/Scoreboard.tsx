import type { MatchState, PlayerRef, Team } from "@padel-coach-mgmt/scoring-engine";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { pairOf, teamOf } from "@/domain/match";
import { cn } from "@/lib/utils";

const TEAMS: readonly Team[] = ["A", "B"];

export function Scoreboard({
  state,
  names,
}: {
  state: MatchState;
  names: Record<PlayerRef, string>;
}) {
  const { t } = useTranslation();
  const serving = state.status === "in_progress" ? state.server : null;
  return (
    <section
      aria-label={t("score.scoreboard")}
      className="flex flex-col gap-2 border-b bg-card px-3 py-2 [@media(max-height:500px)]:py-1"
    >
      <table className="w-full border-separate border-spacing-y-1">
        <tbody>
          {TEAMS.map((team) => (
            <tr key={team} data-testid={`row-${team}`}>
              <th scope="row" className="w-full max-w-0 text-left font-normal text-lg">
                <div className="flex min-w-0 items-center gap-1">
                  {pairOf(team).map((p, i) => (
                    <span key={p} className="flex min-w-0 items-center gap-1.5">
                      {i === 1 && <span aria-hidden="true">/</span>}
                      {serving === p && (
                        <span
                          aria-hidden="true"
                          className="size-3 shrink-0 rounded-full bg-lime-500 ring-2 ring-foreground"
                        />
                      )}
                      <span className={cn("truncate", serving === p && "font-bold")}>
                        {names[p]}
                      </span>
                      {serving === p && <span className="sr-only">{t("score.serving")}</span>}
                    </span>
                  ))}
                </div>
              </th>
              {state.sets.map((set, i) => (
                <td
                  // biome-ignore lint/suspicious/noArrayIndexKey: sets are positional
                  key={i}
                  data-testid={`set-${i}-${team}`}
                  className={cn(
                    "w-10 min-w-10 text-center font-mono text-2xl tabular-nums [@media(max-height:500px)]:text-xl",
                    set.winner === team && "font-bold",
                    set.winner && set.winner !== team && "text-muted-foreground",
                  )}
                >
                  {set.matchTieBreak ? set.matchTieBreak[team] : set.games[team]}
                </td>
              ))}
              <td
                data-testid={`points-${team}`}
                className="w-20 min-w-20 rounded-md bg-primary text-center font-bold font-mono text-4xl text-primary-foreground tabular-nums [@media(max-height:500px)]:text-2xl"
              >
                {state.status === "finished" ? "" : state.game.display[team]}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <StatusLine state={state} names={names} />
    </section>
  );
}

function StatusLine({ state, names }: { state: MatchState; names: Record<PlayerRef, string> }) {
  const { t } = useTranslation();
  if (state.status !== "in_progress") return null;
  const pair = (team: Team) => `${names[`${team}1`]} / ${names[`${team}2`]}`;
  const { flags } = state;
  const badges: string[] = [];
  if (flags.isDecisivePoint) {
    badges.push(
      t(state.format.deuceMode === "star_point" ? "score.starPoint" : "score.goldenPoint"),
    );
  }
  const flagged = (key: "isMatchPoint" | "isSetPoint" | "isBreakPoint", label: string) => {
    const teams = flags[key];
    if (teams.length === 1 && teams[0]) badges.push(`${label} · ${pair(teams[0])}`);
    else if (teams.length === 2) badges.push(label);
  };
  flagged("isMatchPoint", t("score.matchPoint"));
  if (flags.isMatchPoint.length === 0) flagged("isSetPoint", t("score.setPoint"));
  flagged("isBreakPoint", t("score.breakPoint"));
  const sideA = state.sides?.A;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" aria-live="polite">
      {state.isMatchTieBreak && <Badge variant="secondary">{t("score.matchTieBreak")}</Badge>}
      {state.isTieBreak && !state.isMatchTieBreak && (
        <Badge variant="secondary">{t("score.tieBreak")}</Badge>
      )}
      {badges.map((b) => (
        <Badge key={b} data-testid="pressure">
          {b}
        </Badge>
      ))}
      {sideA && (
        <span className="ml-auto text-muted-foreground" data-testid="sides">
          {t("score.sidesLine", { pair: pair("A"), side: t(`sides.${sideA}`) })}
        </span>
      )}
      {state.server && (
        <span className="sr-only">
          {t("score.serverIs", { name: names[state.server], team: teamOf(state.server) })}
        </span>
      )}
    </div>
  );
}
