// Tag mode (S9a): tagging a finished match one point at a time, at L3, e.g. next to a video.
// It starts at the first point without a shot; finishing a point moves to the next. Keys on a
// laptop: the strip's keys, N for the next point, P for the previous, Escape to stop.
import type { PlayerRef, PointRecord } from "@padel-coach-mgmt/scoring-engine";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { L2Strip } from "@/components/scoring/L2Strip";
import { Button } from "@/components/ui/button";
import { useShortcuts } from "@/hooks/useShortcuts";
import { useTagFlow, type WriteTag } from "@/hooks/useTagFlow";

export function TagMode({
  points,
  names,
  write,
  onExit,
}: {
  points: readonly PointRecord[];
  names: Record<PlayerRef, string>;
  write: WriteTag;
  onExit: () => void;
}) {
  const { t } = useTranslation();
  const firstUntagged = Math.max(
    0,
    points.findIndex((p) => !p.detail?.shotType),
  );
  const [index, setIndex] = useState(firstUntagged);
  const point = points[index];
  const go = (i: number) => {
    const p = points[i];
    if (!p) return;
    setIndex(i);
    flow.open({ eventId: p.eventId, winner: p.winner, server: p.server, l3: true });
  };
  const flow = useTagFlow(write, () => go(index + 1));
  // Open the first untagged point when tag mode starts.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, on mount
  useEffect(() => go(firstUntagged), []);
  useShortcuts({
    ...flow.shortcuts,
    KeyN: () => go(index + 1),
    KeyP: () => go(index - 1),
    Escape: onExit,
  });
  if (!point) return null;
  const before = point.scoreBefore;
  return (
    <section
      aria-labelledby="tag-mode"
      className="flex flex-col gap-3 rounded-2xl border bg-card p-3"
      data-testid="tag-mode"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="tag-mode" className="font-bold">
          {t("l3.tagModePoint", { n: index + 1, total: points.length })}
        </h2>
        <Button variant="outline" size="sm" onClick={onExit}>
          {t("l3.tagModeDone")}
        </Button>
      </div>
      <p className="text-muted-foreground text-sm" data-testid="tag-mode-point">
        {t("l3.tagModeContext", {
          set: point.setIndex + 1,
          games: `${before.games.A}-${before.games.B}`,
          points: `${before.display.A}-${before.display.B}`,
          server: names[point.server],
        })}
      </p>
      {flow.tag && <L2Strip target={flow.tag} names={names} {...flow.strip} />}
      <div className="flex justify-between gap-2">
        <Button variant="ghost" disabled={index === 0} onClick={() => go(index - 1)}>
          <ChevronLeftIcon />
          {t("l3.previous")}
          <kbd className="ml-1 hidden rounded border px-1 font-mono text-xs lg:inline">P</kbd>
        </Button>
        <Button variant="ghost" disabled={index >= points.length - 1} onClick={() => go(index + 1)}>
          {t("l3.next")}
          <kbd className="ml-1 hidden rounded border px-1 font-mono text-xs lg:inline">N</kbd>
          <ChevronRightIcon />
        </Button>
      </div>
    </section>
  );
}
