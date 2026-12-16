import type { TFunction } from "i18next";
import type { LocalPlayer } from "@/db/db";
import type { PlayerStats } from "@/domain/stats";

/** "Level 4.5 · Right side · 32 matches": the parts that are known (S3c D2). */
export function playerMeta(t: TFunction, p: LocalPlayer, stats?: PlayerStats): string {
  return [
    p.level !== undefined ? t("players.levelValue", { level: p.level.toFixed(1) }) : null,
    p.preferredSide ? t(`players.sideShort.${p.preferredSide}`) : null,
    stats ? t("players.matches", { count: stats.played }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
