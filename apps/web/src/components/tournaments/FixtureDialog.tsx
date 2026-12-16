// One fixture, for the owner (S8a): start or open its match, set its court, record a result
// without live scoring (S8 D7), or withdraw a pair (S8 D10). A result the next round already
// depends on can't change (S8 §3).
import type { Fixture } from "@padel-coach-mgmt/tournaments";
import { useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { db, type LocalMatch, type LocalTournament } from "@/db/db";
import {
  setFixtureCourt,
  setFixtureTime,
  setResult,
  startFixture,
  withdrawEntry,
} from "@/db/tournaments";
import type { TournamentView } from "@/domain/tournament";
import { fromLocalInput, toLocalInput } from "@/lib/dates";
import { FixtureStatus, useRoundTitle } from "./FixtureList";

type SetRow = { A: string; B: string };

/**
 * A result-only score is valid when its sets are filled from the first with no gaps, none is
 * level, and the match is decided by the last one entered (best of `bestOf`).
 */
export function checkResult(
  rows: readonly SetRow[],
  filled: readonly { A: number; B: number }[],
  bestOf: number,
): { winner: "A" | "B" | null; valid: boolean } {
  const gap = rows.findIndex((r) => r.A === "" || r.B === "");
  const contiguous = filled.length === (gap === -1 ? rows.length : gap);
  const need = Math.ceil(bestOf / 2);
  let a = 0;
  let b = 0;
  let decidedAt = -1;
  filled.forEach((s, i) => {
    if (s.A > s.B) a++;
    else if (s.B > s.A) b++;
    if (decidedAt < 0 && (a >= need || b >= need)) decidedAt = i;
  });
  const winner = a >= need ? "A" : b >= need ? "B" : null;
  const valid =
    contiguous && filled.every((s) => s.A !== s.B) && decidedAt === filled.length - 1 && !!winner;
  return { winner, valid };
}

/** A race's result-only score (S8b): both filled and adding up to the total; a tie is fine. */
export function checkRace(
  row: SetRow | undefined,
  totalPoints: number,
): { winner: "A" | "B" | null; valid: boolean; score: { A: number; B: number } } {
  const score = { A: Number(row?.A || 0), B: Number(row?.B || 0) };
  const valid = !!row && row.A !== "" && row.B !== "" && score.A + score.B === totalPoints;
  return { winner: score.A === score.B ? null : score.A > score.B ? "A" : "B", valid, score };
}

export function FixtureDialog({
  tournament,
  view,
  fixture,
  match,
  onOpenChange,
}: {
  tournament: LocalTournament;
  view: TournamentView;
  fixture: Fixture | null;
  match: LocalMatch | undefined;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const navigate = useNavigate();
  const title = useRoundTitle(view);
  const race = tournament.matchFormat.race;
  const sets = race ? 1 : tournament.matchFormat.bestOf;
  const [rows, setRows] = useState<SetRow[]>([]);
  const [withdrawing, setWithdrawing] = useState<string | null>(null);
  const [lastFixture, setLastFixture] = useState<string | null>(null);
  if (fixture && fixture.id !== lastFixture) {
    setLastFixture(fixture.id);
    setWithdrawing(null);
    setRows(
      Array.from({ length: sets }, (_, i) => {
        const s = fixture.result?.sets[i];
        return { A: s ? String(s.A) : "", B: s ? String(s.B) : "" };
      }),
    );
  }
  if (!fixture) return null;

  const a = view.tour.side(fixture, "A");
  const b = view.tour.side(fixture, "B");
  const nameA = view.sideName(fixture, "A");
  const nameB = view.sideName(fixture, "B");
  const status = view.tour.status(fixture);
  const locked = !view.tour.canChange(fixture.id);
  const filled = rows
    .filter((r) => r.A !== "" && r.B !== "")
    .map((r) => ({ A: Number(r.A), B: Number(r.B) }));
  const raceResult = race ? checkRace(rows[0], race.totalPoints) : null;
  const { winner: resultWinner, valid: validResult } =
    raceResult ?? checkResult(rows, filled, sets);
  const resultSets = raceResult ? [raceResult.score] : filled;

  async function start() {
    if (!fixture) return;
    const m = await startFixture(db, tournament.id, fixture.id);
    await navigate({ to: "/matches/$matchId/start", params: { matchId: m.id } });
  }

  return (
    <Dialog open={fixture !== null} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t("common.close")}>
        <DialogTitle>{title(fixture)}</DialogTitle>
        <DialogDescription>
          {nameA ?? t("tournaments.tbd")} – {nameB ?? t("tournaments.tbd")}
        </DialogDescription>
        <div className="flex flex-wrap items-center gap-2">
          <FixtureStatus view={view} fixture={fixture} />
          {view.score(fixture)?.text && (
            <span className="font-semibold tabular-nums">{view.score(fixture)?.text}</span>
          )}
        </div>

        {match ? (
          <Button
            variant="lime"
            size="lg"
            onClick={() =>
              void navigate({ to: "/matches/$matchId", params: { matchId: match.id } })
            }
          >
            {t("tournaments.openMatch")}
          </Button>
        ) : (
          status !== "waiting" &&
          !fixture.result && (
            <Button
              variant="lime"
              size="lg"
              onClick={() => void start()}
              disabled={status === "done"}
            >
              {t("tournaments.startMatch")}
            </Button>
          )
        )}

        {tournament.courts.length > 0 && (
          <Label className="grid gap-1.5">
            {t("tournaments.courtLabel")}
            <NativeSelect
              value={fixture.court ?? ""}
              onChange={(e) => void setFixtureCourt(db, tournament.id, fixture.id, e.target.value)}
            >
              <option value="">{t("tournaments.noCourt")}</option>
              {tournament.courts.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </NativeSelect>
          </Label>
        )}

        {!match && status !== "done" && (
          <Label className="grid gap-1.5">
            {t("tournaments.timeLabel")}
            <Input
              type="datetime-local"
              value={fixture.time ? toLocalInput(fixture.time) : ""}
              onChange={(e) =>
                void setFixtureTime(
                  db,
                  tournament.id,
                  fixture.id,
                  e.target.value ? fromLocalInput(e.target.value) : "",
                )
              }
            />
          </Label>
        )}

        {!match && nameA && nameB && (
          <fieldset className="grid gap-2 rounded-xl border p-3" disabled={locked}>
            <legend className="px-1 font-semibold">{t("tournaments.resultOnly")}</legend>
            <p className="text-muted-foreground text-sm">
              {race
                ? t("tournaments.raceResultHint", { total: race.totalPoints })
                : t("tournaments.resultOnlyHint")}
            </p>
            {rows.map((r, i) => (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: sets are positional
                key={i}
                className="grid grid-cols-[4rem_1fr_1fr] items-center gap-2"
              >
                <span className="text-sm">
                  {race ? t("tournaments.pointsShort") : t("tournaments.setN", { n: i + 1 })}
                </span>
                <Input
                  type="number"
                  min={0}
                  max={99}
                  inputMode="numeric"
                  aria-label={
                    race
                      ? t("tournaments.pointsFor", { name: nameA })
                      : t("tournaments.gamesFor", { set: i + 1, name: nameA })
                  }
                  value={r.A}
                  onChange={(e) =>
                    setRows(rows.map((x, j) => (j === i ? { ...x, A: e.target.value } : x)))
                  }
                />
                <Input
                  type="number"
                  min={0}
                  max={99}
                  inputMode="numeric"
                  aria-label={
                    race
                      ? t("tournaments.pointsFor", { name: nameB })
                      : t("tournaments.gamesFor", { set: i + 1, name: nameB })
                  }
                  value={r.B}
                  onChange={(e) =>
                    setRows(rows.map((x, j) => (j === i ? { ...x, B: e.target.value } : x)))
                  }
                />
              </div>
            ))}
            <div className="flex gap-2">
              <Button
                variant="outline"
                disabled={!validResult}
                onClick={() =>
                  void setResult(db, tournament.id, fixture.id, {
                    sets: resultSets,
                    winner: resultWinner,
                  })
                }
              >
                {t("tournaments.saveResult")}
              </Button>
              {fixture.result && (
                <Button
                  variant="ghost"
                  onClick={() => void setResult(db, tournament.id, fixture.id, null)}
                >
                  {t("tournaments.clearResult")}
                </Button>
              )}
            </div>
          </fieldset>
        )}
        {locked && (
          <p role="note" className="text-muted-foreground text-sm">
            {t("tournaments.locked")}
          </p>
        )}

        {status !== "done" && (a || b) && (
          <div className="grid gap-2">
            {withdrawing ? (
              <div
                role="alertdialog"
                aria-labelledby={`${id}-wd`}
                className="grid gap-2 rounded-xl border p-3"
              >
                <p id={`${id}-wd`}>
                  {t("tournaments.withdrawConfirm", { name: view.entryName(withdrawing) })}
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="destructive"
                    onClick={() => {
                      void withdrawEntry(db, tournament.id, withdrawing);
                      setWithdrawing(null);
                    }}
                  >
                    {t("tournaments.withdraw")}
                  </Button>
                  <Button variant="outline" onClick={() => setWithdrawing(null)}>
                    {t("common.cancel")}
                  </Button>
                </div>
              </div>
            ) : (
              [a, b].map(
                (e) =>
                  e && (
                    <Button
                      key={e}
                      variant="ghost"
                      className="justify-start"
                      onClick={() => setWithdrawing(e)}
                    >
                      {t("tournaments.withdrawPair", { name: view.entryName(e) })}
                    </Button>
                  ),
              )
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
