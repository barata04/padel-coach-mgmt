// The live scoring screen (S2 §2). The score is replayed from the event log on every change.
import type {
  MatchEndReason,
  PlayerRef,
  PointOutcomeKind,
  Side,
  Team,
} from "@padel-coach-mgmt/scoring-engine";
import { createFileRoute, Link, Navigate, useRouter } from "@tanstack/react-router";
import { ArrowLeftIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  isServeOutcome,
  L2Strip,
  OUTCOME_KEYS,
  outcomesFor,
  pairForOutcome,
  type TagTarget,
} from "@/components/scoring/L2Strip";
import { type DialogName, MatchMenu } from "@/components/scoring/MatchMenu";
import { PointButtons } from "@/components/scoring/PointButtons";
import { ChangeEndsPrompt, ReceiverPicker, ServerChoicePrompt } from "@/components/scoring/Prompts";
import { Scoreboard } from "@/components/scoring/Scoreboard";
import { SetSummaryCard } from "@/components/scoring/SetSummaryCard";
import { UndoBar } from "@/components/scoring/UndoBar";
import { ScoredElsewhere } from "@/components/sync/ScoredElsewhere";
import { SyncStatus } from "@/components/sync/SyncStatus";
import { Button } from "@/components/ui/button";
import { db } from "@/db/db";
import {
  annotatePoint,
  chooseServer,
  correctSides,
  EngineRejected,
  endMatch,
  exportMatch,
  MatchReadOnly,
  scorePoint,
  setCaptureLevel,
  undo,
} from "@/db/repo";
import { FixtureLocked } from "@/db/tournaments";
import { latestUndoable, other, pairOf, teamOf } from "@/domain/match";
import { reportOf } from "@/domain/report";
import { useLeaseWatch } from "@/hooks/useLeaseWatch";
import { useMatch } from "@/hooks/useMatch";
import { useShortcuts } from "@/hooks/useShortcuts";
import { useWakeLock } from "@/hooks/useWakeLock";
import { downloadJson } from "@/lib/download";
import { playClick, vibrate } from "@/lib/feedback";
import { useScoringUi } from "@/stores/scoring";
import { useSettings } from "@/stores/settings";

export const Route = createFileRoute("/matches/$matchId/")({
  component: ScoreMatch,
});

/**
 * Engine rejections can only come from stale UI state (e.g. a double submit), and read-only
 * refusals from a takeover landing mid-tap; ignore them.
 */
async function ignoreRejected(p: Promise<unknown>): Promise<void> {
  try {
    await p;
  } catch (e) {
    if (!(e instanceof EngineRejected || e instanceof MatchReadOnly)) throw e;
  }
}

function ScoreMatch() {
  const { t } = useTranslation();
  const router = useRouter();
  const { matchId } = Route.useParams();
  const view = useMatch(matchId);
  const ui = useScoringUi();
  const settings = useSettings();
  const [receiver, setReceiver] = useState<PlayerRef | null>(null);
  /** The point the L2 strip tags (S6 D4); the next point closes it. */
  const [tag, setTag] = useState<TagTarget | null>(null);
  /** The set whose summary card is showing (S6 D5). */
  const [setCard, setSetCard] = useState<number | null>(null);
  const closeCard = useCallback(() => setSetCard(null), []);
  const [flash, setFlash] = useState<{ team: Team; key: number } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialog, setDialog] = useState<DialogName>(null);
  const [now, setNow] = useState(() => Date.now());
  /** Undo refused: the next round of the tournament already depends on this result (S8 §3). */
  const [fixtureLocked, setFixtureLocked] = useState(false);

  // Read-only: another device scores it, or refused points wait for review (ADR-004, S3 D5).
  const readOnly = !!view && !view.scoredHere;
  const live = view?.status === "live" && !readOnly;
  useWakeLock(live);
  useLeaseWatch(
    matchId,
    live ? "scoring" : readOnly && view?.status === "live" && !view.rejected ? "watching" : "off",
  );

  // Re-render when the Redo bar expires.
  const redo = ui.redo;
  const redoUntil = redo && redo.matchId === matchId ? redo.visibleUntil : 0;
  useEffect(() => {
    const ms = redoUntil - Date.now();
    if (ms <= 0) return;
    const timer = setTimeout(() => setNow(Date.now()), ms + 10);
    return () => clearTimeout(timer);
  }, [redoUntil]);

  const state = view?.replayed.state;
  const pointCount = state?.pointCount ?? 0;
  const endsPending =
    live && !!view?.endsChangedByLastPoint && ui.endsAcknowledgedAt[matchId] !== pointCount;
  const choiceDue = live && !endsPending ? (state?.serverChoiceDue ?? null) : null;
  const decisive = live && !!state?.flags.isDecisivePoint && !choiceDue && !endsPending;
  const receivingTeam = state?.server ? other(teamOf(state.server)) : null;
  const pointsBlocked = !live || endsPending || choiceDue !== null;
  const redoVisible =
    redoUntil > Math.max(now, Date.now() - 1) && (ui.redo?.points.length ?? 0) > 0;
  const canUndo = !readOnly && !!state && !!latestUndoable(state);
  const anyDialogOpen = menuOpen || dialog !== null;

  const captureLevel = view?.match.captureLevel ?? "L1";
  const cardSummary = useMemo(
    () =>
      view && setCard !== null ? (reportOf(view.match, view.events).sets[setCard] ?? null) : null,
    [view, setCard],
  );

  async function onPoint(team: Team) {
    if (pointsBlocked || !ui.acceptPointTap(Date.now())) return;
    const detail = decisive && receiver ? { receiver } : undefined;
    const server = state?.server ?? null;
    setReceiver(null);
    setTag(null); // the next point skips the strip (S6 D4)
    setSetCard(null);
    ui.clearRedo();
    const appended = await scorePoint(db, matchId, team, detail).catch((e: unknown) => {
      if (e instanceof EngineRejected || e instanceof MatchReadOnly) return null;
      throw e;
    });
    if (appended) {
      const setWon = appended.milestones.find((m) => m.type === "SetWon");
      if (setWon?.type === "SetWon") setSetCard(setWon.setIndex);
      if (captureLevel === "L2" && server) {
        setTag({ eventId: appended.event.id, winner: team, server });
      }
    }
    setFlash((f) => ({ team, key: (f?.key ?? 0) + 1 }));
    if (settings.sound) playClick();
    if (settings.vibration) vibrate();
  }

  function onOutcome(outcome: PointOutcomeKind) {
    if (!tag || !outcomesFor(tag).includes(outcome)) return;
    if (isServeOutcome(outcome)) {
      setTag(null);
      void ignoreRejected(annotatePoint(db, matchId, tag.eventId, outcome));
    } else setTag({ ...tag, outcome });
  }

  function onTagPlayer(player: PlayerRef) {
    if (!tag?.outcome) return;
    setTag(null);
    void ignoreRejected(annotatePoint(db, matchId, tag.eventId, tag.outcome, player));
  }

  const tagPlayerAt = (i: 0 | 1) => {
    if (tag?.outcome) onTagPlayer(pairOf(pairForOutcome(tag, tag.outcome))[i]);
  };

  async function onUndo() {
    if (!canUndo) return;
    setTag(null);
    const undone = await undo(db, matchId).catch((e: unknown) => {
      if (e instanceof MatchReadOnly) return undefined;
      if (e instanceof FixtureLocked) {
        setFixtureLocked(true);
        return undefined;
      }
      throw e;
    });
    setReceiver(null);
    if (undone?.type === "PointPlayed") {
      ui.pushUndone(
        matchId,
        { winner: undone.winner, ...(undone.detail ? { detail: undone.detail } : {}) },
        Date.now(),
      );
      setNow(Date.now());
    }
  }

  async function onRedo() {
    if (!redoVisible) return;
    const point = ui.popUndone(matchId);
    if (point) await ignoreRejected(scorePoint(db, matchId, point.winner, point.detail));
  }

  function onChoose(index: 0 | 1) {
    if (choiceDue) void ignoreRejected(chooseServer(db, matchId, pairOf(choiceDue)[index]));
    else if (decisive && receivingTeam) {
      const p = pairOf(receivingTeam)[index];
      setReceiver((r) => (r === p ? null : p));
    }
  }

  const ackEnds = () => ui.acknowledgeEnds(matchId, pointCount);

  useShortcuts(
    {
      ArrowLeft: () => void onPoint("A"),
      ArrowRight: () => void onPoint("B"),
      KeyZ: () => void onUndo(),
      Backspace: () => void onUndo(),
      KeyY: () => void onRedo(),
      Escape: () => setMenuOpen(true),
      Enter: () => endsPending && ackEnds(),
      NumpadEnter: () => endsPending && ackEnds(),
      Digit1: () => onChoose(0),
      Numpad1: () => onChoose(0),
      Digit2: () => onChoose(1),
      Numpad2: () => onChoose(1),
      "?": () => setDialog("help"),
      // L2 (S6 D11): only while the strip is open.
      ...(tag
        ? {
            ...Object.fromEntries(
              Object.entries(OUTCOME_KEYS).map(([key, o]) => [key, () => onOutcome(o)]),
            ),
            KeyJ: () => tagPlayerAt(0),
            KeyK: () => tagPlayerAt(1),
          }
        : {}),
    },
    !!view && !anyDialogOpen,
  );

  if (view === undefined || !state) return null;
  if (view === null) return <p className="p-4">{t("match.notFound")}</p>;
  if (view.status === "scheduled") {
    return <Navigate to="/matches/$matchId/start" params={{ matchId }} replace />;
  }
  const { names } = view;
  const pair = (team: Team) => `${names[`${team}1`]} / ${names[`${team}2`]}`;

  async function onExport() {
    const file = await exportMatch(db, matchId);
    downloadJson(`padel-match-${matchId.slice(0, 8)}.json`, file);
  }

  return (
    // The design's dark scorer in every theme (S3c D1): a dark scoreboard over a light panel.
    <div
      className="flex h-dvh flex-col bg-night"
      data-testid="scoring"
      data-events={view.events.length}
    >
      <h1 className="sr-only">{t("score.title", { a: pair("A"), b: pair("B") })}</h1>
      <div className="dark relative text-night-text">
        <Scoreboard
          state={state}
          names={names}
          place={[view.match.venue, view.match.court].filter(Boolean).join(" · ")}
        />
        {cardSummary && <SetSummaryCard summary={cardSummary} names={names} onClose={closeCard} />}
      </div>
      <div className="flex min-h-0 flex-1 flex-col rounded-t-3xl bg-background pt-1 dark:bg-card">
        {tag && live && !readOnly && (
          <L2Strip
            target={tag}
            names={names}
            onOutcome={onOutcome}
            onPlayer={onTagPlayer}
            onClose={() => setTag(null)}
          />
        )}
        {decisive && receivingTeam && (
          <ReceiverPicker
            team={receivingTeam}
            names={names}
            selected={receiver}
            onSelect={setReceiver}
          />
        )}
        <div className="relative flex min-h-0 flex-1 flex-col">
          {readOnly && (view.status !== "finished" || view.rejected > 0) ? (
            <ScoredElsewhere
              matchId={matchId}
              leaseLost={view.leaseLost}
              rejected={view.rejected}
            />
          ) : view.status === "finished" ? (
            <section className="flex flex-1 flex-col items-center justify-center gap-4 p-4 text-center">
              <h2 className="font-bold font-display text-3xl">{t("score.finished")}</h2>
              {state.winner && (
                <p className="text-xl">{t("summary.winner", { name: pair(state.winner) })}</p>
              )}
              <Button asChild size="touch" variant="lime">
                <Link to="/matches/$matchId/details" params={{ matchId }}>
                  {t("score.details")}
                </Link>
              </Button>
            </section>
          ) : (
            <PointButtons
              names={names}
              disabled={pointsBlocked}
              flash={flash}
              onPoint={(team) => void onPoint(team)}
            />
          )}
          {endsPending && <ChangeEndsPrompt onConfirm={ackEnds} />}
          {choiceDue && (
            <ServerChoicePrompt
              team={choiceDue}
              names={names}
              onChoose={(p) => void ignoreRejected(chooseServer(db, matchId, p))}
            />
          )}
        </div>
        <UndoBar
          canUndo={canUndo}
          redoVisible={redoVisible}
          onUndo={() => void onUndo()}
          onRedo={() => void onRedo()}
          start={
            <Button
              variant="outline"
              size="iconTouch"
              className="border-border bg-card"
              aria-label={t("nav.back")}
              onClick={() =>
                window.history.length > 1
                  ? router.history.back()
                  : void router.navigate({ to: "/matches" })
              }
            >
              <ArrowLeftIcon />
            </Button>
          }
          middle={
            fixtureLocked ? (
              <p role="status" className="text-center text-sm">
                {t("tournaments.locked")}
              </p>
            ) : (
              <SyncStatus compact />
            )
          }
          end={
            <MatchMenu
              matchId={matchId}
              open={menuOpen}
              onOpenChange={setMenuOpen}
              live={live}
              names={names}
              sideA={state.sides?.A ?? null}
              captureLevel={captureLevel}
              onCaptureLevel={(level) => {
                if (level === "L1") setTag(null);
                void setCaptureLevel(db, matchId, level);
              }}
              onExport={() => void onExport()}
              onCorrectSides={(side: Side) => void ignoreRejected(correctSides(db, matchId, side))}
              onEnd={(reason: MatchEndReason, winner?: Team) =>
                void ignoreRejected(endMatch(db, matchId, reason, winner))
              }
              dialog={dialog}
              onDialogChange={setDialog}
            />
          }
        />
      </div>
    </div>
  );
}
