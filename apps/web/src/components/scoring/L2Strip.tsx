// L2 capture (S6 D4): after a point, how it ended and by whom, in a strip that never covers the
// point buttons and never blocks the next point. Ace and double fault need one more tap (the
// server is filled in); a winner or an error needs the outcome and the player. At L3 (S9 D5) the
// strip goes on to the last shot and its zone.
import type { ShotFamily } from "@padel-coach-mgmt/contracts";
import type { PlayerRef, PointOutcomeKind, Team } from "@padel-coach-mgmt/scoring-engine";
import { XIcon } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { other, pairOf, teamOf } from "@/domain/match";
import { cn } from "@/lib/utils";
import { L3Picker } from "./L3Picker";

export interface TagTarget {
  readonly eventId: string;
  readonly winner: Team;
  readonly server: PlayerRef;
  /** Chosen, waiting for the player. */
  readonly outcome?: PointOutcomeKind;
  /** L3: the shot and zone follow the player. */
  readonly l3?: boolean;
  /** L3: the player, once chosen. */
  readonly player?: PlayerRef;
  readonly family?: ShotFamily;
  readonly shot?: string;
}

/** The strip is past the player, choosing the shot or the zone (L3). */
export const atL3Step = (t: TagTarget) =>
  !!t.l3 && !!t.outcome && (t.player !== undefined || isServeOutcome(t.outcome));

/** Keyboard keys while the strip is open (S6 D11). */
export const OUTCOME_KEYS: Record<string, PointOutcomeKind> = {
  KeyW: "winner",
  KeyF: "forced_error",
  KeyU: "unforced_error",
  KeyA: "ace",
  KeyD: "double_fault",
};

const KEY_OF: Record<PointOutcomeKind, string> = {
  winner: "W",
  forced_error: "F",
  unforced_error: "U",
  ace: "A",
  double_fault: "D",
};

/** The outcomes that fit the point: an ace only if the server's pair won it, and so on. */
export function outcomesFor(target: TagTarget): PointOutcomeKind[] {
  const served = teamOf(target.server) === target.winner;
  return ["winner", "forced_error", "unforced_error", served ? "ace" : "double_fault"];
}

/** Whose players can be named for an outcome: the winners' for a winner, else the losers'. */
export const pairForOutcome = (target: TagTarget, outcome: PointOutcomeKind): Team =>
  outcome === "winner" ? target.winner : other(target.winner);

export const isServeOutcome = (o: PointOutcomeKind) => o === "ace" || o === "double_fault";

export function L2Strip({
  target,
  names,
  onOutcome,
  onPlayer,
  onFamily,
  onShot,
  onZone,
  onClose,
}: {
  target: TagTarget;
  names: Record<PlayerRef, string>;
  onOutcome: (o: PointOutcomeKind) => void;
  onPlayer: (p: PlayerRef) => void;
  onFamily?: (f: ShotFamily) => void;
  onShot?: (code: string) => void;
  onZone?: (code: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const l3 = atL3Step(target);
  const pair = target.outcome && !l3 ? pairOf(pairForOutcome(target, target.outcome)) : null;
  return (
    <section
      aria-labelledby={id}
      data-testid="l2-strip"
      className="flex flex-col gap-2 border-border border-b px-3 pt-2 pb-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={id} className="font-semibold text-muted-foreground text-sm">
          {l3
            ? t(target.shot ? "l3.zoneTitle" : "l3.shotTitle", {
                name: target.player ? names[target.player] : "",
              })
            : target.outcome
              ? t("l2.whoTitle", { outcome: t(`l2.outcome.${target.outcome}`) })
              : t("l2.title", {
                  pair: pairOf(target.winner)
                    .map((p) => names[p])
                    .join(" / "),
                })}
        </h2>
        <Button variant="ghost" size="sm" onClick={onClose} aria-label={t("l2.skip")}>
          <XIcon />
          {t("l2.skip")}
        </Button>
      </div>
      {l3 ? (
        <L3Picker
          step={target}
          onFamily={(f) => onFamily?.(f)}
          onShot={(s) => onShot?.(s)}
          onZone={(z) => onZone?.(z)}
        />
      ) : pair ? (
        <div className="grid grid-cols-2 gap-2">
          {pair.map((p, i) => (
            <Button
              key={p}
              size="touch"
              variant="outline"
              className="min-w-0 truncate"
              onClick={() => onPlayer(p)}
            >
              <span className="truncate">{names[p]}</span>
              <kbd className="ml-1 hidden rounded border px-1 font-mono text-xs lg:inline">
                {i === 0 ? "J" : "K"}
              </kbd>
            </Button>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {outcomesFor(target).map((o) => (
            <Button
              key={o}
              size="touch"
              variant="outline"
              className={cn("min-w-0 px-2 text-base", isServeOutcome(o) && "border-lime")}
              onClick={() => onOutcome(o)}
            >
              <span className="truncate">{t(`l2.outcome.${o}`)}</span>
              <kbd className="ml-1 hidden rounded border px-1 font-mono text-xs lg:inline">
                {KEY_OF[o]}
              </kbd>
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}
