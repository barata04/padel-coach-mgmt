// Player detail (S9b): record, monthly trends, partners and opponents, with filters; edit the
// player, or merge them into another (S9 D11: an alias, events untouched) and unmerge.
import { type Filters as F, filterFacts, pairKey, playerCareer } from "@padel-coach-mgmt/analytics";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PencilIcon } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppHeader } from "@/components/AppHeader";
import { Filters } from "@/components/career/Filters";
import { Record } from "@/components/career/Record";
import { TogetherList } from "@/components/career/TogetherList";
import { Trends } from "@/components/career/Trends";
import { PlayerDialog } from "@/components/players/PlayerDialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { db, type LocalPlayer } from "@/db/db";
import { mergePlayer } from "@/db/repo";
import { useCareer } from "@/hooks/useCareer";

export const Route = createFileRoute("/players/$playerId")({
  component: PlayerPage,
});

function PlayerPage() {
  const { playerId } = Route.useParams();
  const { t } = useTranslation();
  const id = useId();
  const career = useCareer();
  const [filters, setFilters] = useState<F>({});
  // A snapshot: the live player changes on every sync write, which would reset the open form.
  const [editing, setEditing] = useState<LocalPlayer | null>(null);
  const [mergeInto, setMergeInto] = useState("");
  const [confirming, setConfirming] = useState(false);
  const facts = useMemo(
    () => (career ? filterFacts(career.facts, filters) : []),
    [career, filters],
  );
  const view = useMemo(() => playerCareer(facts, playerId), [facts, playerId]);
  if (!career) return null;
  const player = career.players.get(playerId);
  if (!player || player.deletedAt) {
    return (
      <div className="flex min-h-dvh flex-col">
        <AppHeader title={t("players.title")} back="/players" />
        <p className="m-4 rounded-2xl border bg-card p-4">{t("career.missing")}</p>
      </div>
    );
  }
  const others = [...career.players.values()].filter(
    (p) => p.id !== playerId && !p.deletedAt && !p.mergedInto,
  );
  const names = (ids: readonly string[]) => ids.map(career.name).join(" / ");
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader
        title={player.displayName}
        back="/players"
        actions={
          <Button variant="outline" className="rounded-full" onClick={() => setEditing(player)}>
            <PencilIcon />
            {t("career.edit")}
          </Button>
        }
      />
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 pb-10">
        {player.mergedInto ? (
          <div role="status" className="grid gap-3 rounded-2xl border bg-card p-4">
            <p>
              {t("career.mergedInto", { name: career.name(player.mergedInto) })}{" "}
              <Link
                to="/players/$playerId"
                params={{ playerId: player.mergedInto }}
                className="font-semibold underline"
              >
                {t("career.openMember", { name: career.name(player.mergedInto) })}
              </Link>
            </p>
            <Button
              variant="outline"
              className="self-start"
              onClick={() => void mergePlayer(db, playerId, null)}
            >
              {t("career.unmerge")}
            </Button>
          </div>
        ) : (
          <>
            <Filters value={filters} onChange={setFilters} />
            <Record record={view.record} />
            <Trends trends={view.trends} />
            <div className="grid gap-4 lg:grid-cols-2">
              <TogetherList
                title={t("career.partners")}
                rows={view.partners}
                name={names}
                testId="partners"
                link={(ids) => ({ to: `/teams/${pairKey(playerId, ids[0] ?? "")}` })}
              />
              <TogetherList
                title={t("career.opponents")}
                rows={view.opponents}
                name={names}
                testId="opponents"
                link={(ids) => ({ to: "/h2h", search: { x: playerId, y: ids.join(",") } })}
              />
            </div>
            <section
              aria-labelledby={`${id}-merge`}
              className="grid gap-2 rounded-2xl border bg-card p-4"
            >
              <h2 id={`${id}-merge`} className="font-bold">
                {t("career.merge")}
              </h2>
              <p className="text-muted-foreground text-sm">{t("career.mergeHint")}</p>
              <Label className="grid gap-1 text-sm" htmlFor={`${id}-into`}>
                {t("career.mergeInto")}
                <NativeSelect
                  id={`${id}-into`}
                  value={mergeInto}
                  onChange={(e) => {
                    setMergeInto(e.target.value);
                    setConfirming(false);
                  }}
                >
                  <option value="">{t("tournaments.choose")}</option>
                  {others.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.displayName}
                    </option>
                  ))}
                </NativeSelect>
              </Label>
              {confirming ? (
                <div role="alertdialog" aria-labelledby={`${id}-confirm`} className="grid gap-2">
                  <p id={`${id}-confirm`}>
                    {t("career.mergeConfirm", {
                      name: player.displayName,
                      into: career.name(mergeInto),
                    })}
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="destructive"
                      onClick={() => {
                        void mergePlayer(db, playerId, mergeInto);
                        setConfirming(false);
                      }}
                    >
                      {t("career.mergeButton")}
                    </Button>
                    <Button variant="outline" onClick={() => setConfirming(false)}>
                      {t("common.cancel")}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  variant="outline"
                  className="self-start"
                  disabled={!mergeInto}
                  onClick={() => setConfirming(true)}
                >
                  {t("career.mergeButton")}
                </Button>
              )}
            </section>
          </>
        )}
      </main>
      <PlayerDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        player={editing ?? undefined}
      />
    </div>
  );
}
