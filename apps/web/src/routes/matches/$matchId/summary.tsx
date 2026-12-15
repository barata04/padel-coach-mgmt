// Finished-match summary (S2 §2): final score and points won per pair.
import type { Team } from "@padel-coach-mgmt/scoring-engine";
import { createFileRoute } from "@tanstack/react-router";
import { DownloadIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { db } from "@/db/db";
import { exportMatch } from "@/db/repo";
import { setText } from "@/domain/format";
import { useMatch } from "@/hooks/useMatch";
import { downloadJson } from "@/lib/download";

export const Route = createFileRoute("/matches/$matchId/summary")({
  component: Summary,
});

function Summary() {
  const { t } = useTranslation();
  const { matchId } = Route.useParams();
  const view = useMatch(matchId);
  if (view === undefined) return null;
  if (view === null) return <p className="p-4">{t("match.notFound")}</p>;

  const { state, points } = view.replayed;
  const { names, events } = view;
  const pair = (team: Team) => `${names[`${team}1`]} / ${names[`${team}2`]}`;
  const won = (team: Team) => points.filter((p) => p.winner === team).length;
  const first = events[0]?.createdAt;
  const last = events.at(-1)?.createdAt;
  const minutes =
    first && last ? Math.round((Date.parse(last) - Date.parse(first)) / 60_000) : null;

  return (
    <>
      <AppHeader title={t("summary.title")} back="/" />
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4">
        <Card>
          <CardTitle>
            {state.winner
              ? t("summary.winner", { name: pair(state.winner) })
              : t("summary.noWinner")}
          </CardTitle>
          {state.endReason && state.endReason !== "played" && (
            <p>{t(`endReason.${state.endReason}`)}</p>
          )}
          <p className="font-mono text-2xl tabular-nums" data-testid="final-score">
            {state.sets.map(setText).join("  ")}
          </p>
        </Card>
        <Card>
          <CardTitle>{t("summary.points")}</CardTitle>
          <table className="w-full">
            <tbody>
              {(["A", "B"] as const).map((team) => (
                <tr key={team}>
                  <th scope="row" className="py-1 text-left font-normal">
                    {pair(team)}
                  </th>
                  <td
                    className="text-right font-mono text-xl tabular-nums"
                    data-testid={`points-won-${team}`}
                  >
                    {won(team)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-muted-foreground">
            {t("summary.totalPoints", { count: points.length })}
            {minutes !== null && ` · ${t("summary.duration", { count: minutes })}`}
          </p>
        </Card>
        <Button
          size="touch"
          variant="outline"
          onClick={() =>
            void exportMatch(db, matchId).then((f) =>
              downloadJson(`padel-match-${matchId.slice(0, 8)}.json`, f),
            )
          }
        >
          <DownloadIcon />
          {t("menu.export")}
        </Button>
      </div>
    </>
  );
}
