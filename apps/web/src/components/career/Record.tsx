// A player's or pair's record (S9b): matches, wins, win rate and the last five results.
import type { WinRecord } from "@padel-coach-mgmt/analytics";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

export const pct = (x: number | null) => (x === null ? "–" : `${Math.round(x * 100)}%`);

export function Record({ record }: { record: WinRecord }) {
  const { t } = useTranslation();
  const tiles: [string, string][] = [
    [t("career.matches"), String(record.matches)],
    [t("career.wins"), String(record.wins)],
    [t("career.winRate"), pct(record.winRate)],
  ];
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="record">
      {tiles.map(([label, value]) => (
        <div key={label} className="flex flex-col rounded-2xl border bg-card p-3">
          <span className="font-semibold text-muted-foreground text-xs">{label}</span>
          <span className="font-bold font-display text-2xl tabular-nums">{value}</span>
        </div>
      ))}
      <div className="flex flex-col rounded-2xl border bg-card p-3">
        <span className="font-semibold text-muted-foreground text-xs">{t("career.form")}</span>
        <span className="flex gap-1 pt-2">
          <span className="sr-only">
            {record.form.length
              ? record.form.map((r) => t(r === "W" ? "players.won" : "players.lost")).join(", ")
              : t("career.noForm")}
          </span>
          {record.form.map((r, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: results are positional
              key={i}
              aria-hidden="true"
              className={cn(
                "grid size-6 place-items-center rounded-md font-bold text-xs",
                r === "W" ? "bg-success text-white" : "bg-input",
              )}
            >
              {r === "W" ? t("career.w") : t("career.l")}
            </span>
          ))}
        </span>
      </div>
    </div>
  );
}
