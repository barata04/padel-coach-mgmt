// "Start match" at the court (S2 D6): the first server (required) and the starting sides.
import type { PlayerRef, Side } from "@padel-coach-mgmt/scoring-engine";
import { createFileRoute, Navigate, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AppHeader } from "@/components/AppHeader";
import { ScoredElsewhere } from "@/components/sync/ScoredElsewhere";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { db } from "@/db/db";
import { startMatch } from "@/db/repo";
import { PLAYER_REFS } from "@/domain/match";
import { useMatch } from "@/hooks/useMatch";

export const Route = createFileRoute("/matches/$matchId/start")({
  component: StartMatch,
});

function StartMatch() {
  const { t } = useTranslation();
  const { matchId } = Route.useParams();
  const view = useMatch(matchId);
  const navigate = useNavigate();
  const [firstServer, setFirstServer] = useState<PlayerRef | null>(null);
  const [sideA, setSideA] = useState<Side>("left");

  if (view === undefined) return null;
  if (view === null) return <p className="p-4">{t("match.notFound")}</p>;
  if (view.status !== "scheduled") {
    return <Navigate to="/matches/$matchId" params={{ matchId }} replace />;
  }
  if (!view.scoredHere) {
    // Created on another device, which holds the lease (ADR-024): start it there, or take over.
    return (
      <div className="flex min-h-dvh flex-col">
        <AppHeader title={t("start.title")} back="/" />
        <ScoredElsewhere matchId={matchId} leaseLost={view.leaseLost} rejected={view.rejected} />
      </div>
    );
  }
  const { names } = view;
  const pairName = (t2: "A" | "B") => `${names[`${t2}1`]} / ${names[`${t2}2`]}`;

  async function onStart() {
    if (!firstServer) return;
    await startMatch(db, matchId, { firstServer, startSideA: sideA });
    await navigate({ to: "/matches/$matchId", params: { matchId }, replace: true });
  }

  return (
    <>
      <AppHeader title={t("start.title")} back="/" />
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4">
        <Card>
          <CardTitle id="first-server">{t("start.whoServes")}</CardTitle>
          <fieldset className="grid grid-cols-2 gap-3" aria-labelledby="first-server">
            {PLAYER_REFS.map((p) => (
              <Button
                key={p}
                size="touch"
                variant={firstServer === p ? "default" : "outline"}
                aria-pressed={firstServer === p}
                onClick={() => setFirstServer(p)}
              >
                {names[p]}
              </Button>
            ))}
          </fieldset>
        </Card>
        <Card>
          <CardTitle id="start-side">{t("start.sides", { pair: pairName("A") })}</CardTitle>
          <fieldset className="grid grid-cols-2 gap-3" aria-labelledby="start-side">
            {(["left", "right"] as const).map((side) => (
              <Button
                key={side}
                size="touch"
                variant={sideA === side ? "default" : "outline"}
                aria-pressed={sideA === side}
                onClick={() => setSideA(side)}
              >
                {t(`sides.${side}`)}
              </Button>
            ))}
          </fieldset>
        </Card>
        <Button size="touch" disabled={!firstServer} onClick={() => void onStart()}>
          {t("start.start")}
        </Button>
        {!firstServer && <p className="text-muted-foreground">{t("start.chooseServerFirst")}</p>}
      </div>
    </>
  );
}
