// A tournament (S8a): fixtures to start or record, group standings, the bracket and the
// champion. Every number is derived from the draw and the fixtures' matches, never stored.
import { type Fixture, type Group, type Row, roundsState } from "@padel-coach-mgmt/tournaments";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowUpIcon, Share2Icon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AppHeader } from "@/components/AppHeader";
import { Bracket } from "@/components/tournaments/Bracket";
import { Champion } from "@/components/tournaments/Champion";
import { FixtureDialog } from "@/components/tournaments/FixtureDialog";
import { FixtureList } from "@/components/tournaments/FixtureList";
import { GroupTables } from "@/components/tournaments/GroupTables";
import { Leaderboard } from "@/components/tournaments/Leaderboard";
import { Tabs, type TournamentTab, tabsFor } from "@/components/tournaments/Tabs";
import { TournamentShareDialog } from "@/components/tournaments/TournamentShareDialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { db } from "@/db/db";
import { deleteTournament, drawNextMexicanoRound, setGroupLots } from "@/db/tournaments";
import type { TournamentView } from "@/domain/tournament";
import { useTournament } from "@/hooks/useTournament";

export const Route = createFileRoute("/tournaments/$tournamentId")({
  component: TournamentPage,
});

/** Rows tied on everything a lot would have to decide (S8 D4). */
function tiedOnAll(rows: readonly Row[]) {
  const key = (r: Row) =>
    [r.won, r.setsFor - r.setsAgainst, r.gamesFor - r.gamesAgainst, r.gamesFor].join("|");
  return rows.some((r, i) => i > 0 && key(r) === key(rows[i - 1] as Row));
}

function LotDialog({
  tournamentId,
  view,
  group,
  onClose,
}: {
  tournamentId: string;
  view: TournamentView;
  group: Group | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [order, setOrder] = useState<string[]>([]);
  const [last, setLast] = useState<string | null>(null);
  if (group && group.id !== last) {
    setLast(group.id);
    setOrder(view.tour.standings(group.id).map((r) => r.entryId));
  }
  if (!group) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent closeLabel={t("common.close")}>
        <DialogTitle>{t("tournaments.lots.title", { name: group.name })}</DialogTitle>
        <DialogDescription>{t("tournaments.lots.description")}</DialogDescription>
        <ol className="grid gap-1.5">
          {order.map((e, i) => (
            <li key={e} className="flex min-h-12 items-center gap-2 rounded-xl border px-3">
              <span className="w-5 font-semibold">{i + 1}</span>
              <span className="flex-1">{view.entryName(e)}</span>
              <Button
                variant="ghost"
                size="icon"
                disabled={i === 0}
                aria-label={t("tournaments.lots.up", { name: view.entryName(e) })}
                onClick={() => {
                  const next = [...order];
                  [next[i - 1], next[i]] = [next[i] as string, next[i - 1] as string];
                  setOrder(next);
                }}
              >
                <ArrowUpIcon />
              </Button>
            </li>
          ))}
        </ol>
        <Button
          variant="lime"
          onClick={() => {
            void setGroupLots(db, tournamentId, group.id, order);
            onClose();
          }}
        >
          {t("tournaments.lots.save")}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function TournamentPage() {
  const { tournamentId } = Route.useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const data = useTournament(tournamentId);
  const [tab, setTab] = useState<TournamentTab>("fixtures");
  const [open, setOpen] = useState<Fixture | null>(null);
  const [lotGroup, setLotGroup] = useState<Group | null>(null);
  const [sharing, setSharing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (data === undefined) return null;
  if (data === null || !data.view) {
    return (
      <div className="flex min-h-dvh flex-col">
        <AppHeader title={t("tournaments.title")} back="/tournaments" />
        <p className="m-4 rounded-2xl border bg-card p-4">{t("tournaments.missing")}</p>
      </div>
    );
  }
  const { tournament, view, matchOf } = data;
  // The fixture as it is now (its court or result may have changed while open).
  const current = open ? (view.draw.fixtures.find((f) => f.id === open.id) ?? null) : null;
  const played = matchOf.size > 0 || view.draw.fixtures.some((f) => f.result);
  const rounds = roundsState(view.draw, (f) => view.tour.outcome(f));
  const canDrawNext = rounds.canDrawNext;

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader
        title={tournament.name}
        back="/tournaments"
        actions={
          <Button variant="outline" className="rounded-full" onClick={() => setSharing(true)}>
            <Share2Icon />
            {t("tournaments.share.button")}
          </Button>
        }
      />
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 pb-10">
        <p className="text-muted-foreground text-sm">
          {[
            t(`tournaments.formats.${tournament.format}`),
            view.draw.social
              ? t("tournaments.players", { count: view.draw.social.players.length })
              : t("tournaments.pairs", { count: view.draw.entries.length }),
            tournament.venue,
            tournament.startsOn,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <Champion view={view} />
        <Tabs
          tabs={tabsFor(view, t)}
          value={tab}
          onChange={setTab}
          label={t("tournaments.tabs.label")}
        />
        {tab === "fixtures" && <FixtureList view={view} onOpen={setOpen} />}
        {tab === "groups" && (
          <GroupTables
            view={view}
            action={(g) =>
              view.tour.groupComplete(g.id) && tiedOnAll(view.tour.standings(g.id)) ? (
                <Button variant="outline" onClick={() => setLotGroup(g)}>
                  {t("tournaments.lots.button")}
                </Button>
              ) : null
            }
          />
        )}
        {tab === "bracket" && <Bracket view={view} />}
        {tab === "leaderboard" && <Leaderboard view={view} />}
        {canDrawNext && (
          <Button
            variant="lime"
            size="lg"
            onClick={() => void drawNextMexicanoRound(db, tournament.id)}
          >
            {t("tournaments.drawNextRound", { n: rounds.last + 1 })}
          </Button>
        )}

        {!played && (
          <div className="mt-6">
            {deleting ? (
              <div
                role="alertdialog"
                aria-labelledby="del-t"
                className="grid gap-2 rounded-xl border p-3"
              >
                <p id="del-t">{t("tournaments.deleteConfirm")}</p>
                <div className="flex gap-2">
                  <Button
                    variant="destructive"
                    onClick={async () => {
                      await deleteTournament(db, tournament.id);
                      await navigate({ to: "/tournaments", replace: true });
                    }}
                  >
                    {t("tournaments.delete")}
                  </Button>
                  <Button variant="outline" onClick={() => setDeleting(false)}>
                    {t("common.cancel")}
                  </Button>
                </div>
              </div>
            ) : (
              <Button variant="ghost" onClick={() => setDeleting(true)}>
                <Trash2Icon />
                {t("tournaments.delete")}
              </Button>
            )}
          </div>
        )}
      </main>
      <FixtureDialog
        tournament={tournament}
        view={view}
        fixture={current}
        match={current ? matchOf.get(current.id) : undefined}
        onOpenChange={(o) => !o && setOpen(null)}
      />
      <LotDialog
        tournamentId={tournament.id}
        view={view}
        group={lotGroup}
        onClose={() => setLotGroup(null)}
      />
      <TournamentShareDialog
        tournamentId={tournament.id}
        open={sharing}
        onOpenChange={setSharing}
      />
    </div>
  );
}
