// The live-score bar above the tabs while a match is in progress (S3c §3.2). It opens the
// scorer, which shows the read-only view when another device scores the match.
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { currentPoints } from "@/domain/format";
import type { MatchListItem } from "@/hooks/useMatchList";
import { cn } from "@/lib/utils";

export function LiveBar({ live, className }: { live: MatchListItem; className?: string }) {
  const { t } = useTranslation();
  const { match, pairNames, state, elsewhere } = live;
  const points = currentPoints(state);
  const score = `${points.A}–${points.B}`;
  return (
    <Link
      to="/matches/$matchId"
      params={{ matchId: match.id }}
      data-testid="live-bar"
      aria-label={t("live.barLabel", { a: pairNames.A, b: pairNames.B, score })}
      className={cn(
        "mx-2 mb-2 flex h-14 items-center gap-2.5 rounded-2xl bg-night px-3.5 dark:ring-1 dark:ring-border font-semibold text-night-text text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring",
        className,
      )}
    >
      <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-lime" />
      <span className="min-w-0 flex-1 truncate">
        {pairNames.A} <span className="font-display text-lime tabular-nums">{score}</span>{" "}
        {pairNames.B}
      </span>
      <span className="shrink-0 font-bold text-lime">
        {t(elsewhere ? "live.view" : "live.score")} ›
      </span>
    </Link>
  );
}
