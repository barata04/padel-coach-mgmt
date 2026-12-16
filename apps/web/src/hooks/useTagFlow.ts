// The steps of tagging a point (S6 D4, S9 D5): how it ended, by whom, then at L3 the last shot
// and its zone. Shared by the scorer's strip and tag mode. A tag is written once it is complete,
// or when it is skipped with what was chosen so far (the latest annotation wins, S6 D1).
import type { PlayerRef, PointOutcomeKind } from "@padel-coach-mgmt/scoring-engine";
import { useState } from "react";
import {
  atL3Step,
  isServeOutcome,
  OUTCOME_KEYS,
  outcomesFor,
  pairForOutcome,
  type TagTarget,
} from "@/components/scoring/L2Strip";
import { pickByDigit } from "@/components/scoring/L3Picker";
import { pairOf } from "@/domain/match";

export type WriteTag = (
  t: TagTarget & { outcome: PointOutcomeKind },
  l3: { shotType?: string | undefined; zone?: string | undefined },
) => void;

export function useTagFlow(write: WriteTag, onDone?: () => void) {
  const [tag, setTag] = useState<TagTarget | null>(null);

  function finish(t: TagTarget, zone?: string) {
    if (!t.outcome || (t.l3 && !atL3Step(t))) return;
    write(
      { ...t, outcome: t.outcome },
      { shotType: t.shot ?? (t.l3 && isServeOutcome(t.outcome) ? "serve" : undefined), zone },
    );
  }
  const done = (t: TagTarget, zone?: string) => {
    setTag(null);
    finish(t, zone);
    onDone?.();
  };

  function onOutcome(outcome: PointOutcomeKind) {
    if (!tag || !outcomesFor(tag).includes(outcome)) return;
    if (isServeOutcome(outcome)) {
      // An ace or double fault is a serve: at L3 only its zone is asked.
      const next = { ...tag, outcome, ...(tag.l3 ? { shot: "serve" } : {}) };
      if (tag.l3) setTag(next);
      else done(next);
    } else setTag({ ...tag, outcome });
  }

  function onPlayer(player: PlayerRef) {
    if (!tag?.outcome) return;
    const next = { ...tag, player };
    if (tag.l3) setTag(next);
    else done(next);
  }

  function onZone(zone: string) {
    if (tag) done(tag, zone);
  }

  function onDigit(digit: number) {
    if (!tag || !atL3Step(tag)) return;
    const pick = pickByDigit(tag, digit);
    if (!pick) return;
    if ("family" in pick) setTag({ ...tag, family: pick.family });
    else if ("shot" in pick) setTag({ ...tag, shot: pick.shot });
    else onZone(pick.zone);
  }

  /** Closes the strip, keeping what was chosen. */
  function skip() {
    if (tag) finish(tag);
    setTag(null);
  }

  /** Keyboard shortcuts while a tag is open (S6 D11, S9 D5). */
  const shortcuts: Record<string, () => void> = tag
    ? {
        ...Object.fromEntries(
          Object.entries(OUTCOME_KEYS).map(([key, o]) => [key, () => onOutcome(o)]),
        ),
        KeyJ: () => tag.outcome && onPlayer(pairOf(pairForOutcome(tag, tag.outcome))[0]),
        KeyK: () => tag.outcome && onPlayer(pairOf(pairForOutcome(tag, tag.outcome))[1]),
        ...(atL3Step(tag)
          ? Object.fromEntries(
              [1, 2, 3, 4, 5, 6, 7].flatMap((n) => [
                [`Digit${n}`, () => onDigit(n)],
                [`Numpad${n}`, () => onDigit(n)],
              ]),
            )
          : {}),
      }
    : {};

  return {
    tag,
    open: (t: TagTarget) => setTag(t),
    clear: () => setTag(null),
    skip,
    shortcuts,
    strip: {
      onOutcome,
      onPlayer,
      onFamily: (family: NonNullable<TagTarget["family"]>) => tag && setTag({ ...tag, family }),
      onShot: (shot: string) => tag && setTag({ ...tag, shot }),
      onZone,
      onClose: skip,
    },
  };
}
