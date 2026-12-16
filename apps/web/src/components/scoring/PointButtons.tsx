import type { PlayerRef, Team } from "@padel-coach-mgmt/scoring-engine";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

/**
 * The two point buttons (S2 D1: fixed; pair A on the left, or on top when stacked on a
 * narrow portrait screen, S2 D5).
 */
export function PointButtons({
  names,
  disabled,
  flash,
  onPoint,
}: {
  names: Record<PlayerRef, string>;
  disabled: boolean;
  /** Team whose button flashes, with a key that changes on every point. */
  flash: { team: Team; key: number } | null;
  onPoint: (team: Team) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="grid min-h-0 flex-1 grid-cols-2 gap-3 p-3 portrait:max-[599px]:grid-cols-1 [@media(max-height:500px)]:gap-2 [@media(max-height:500px)]:p-2">
      {(["A", "B"] as const).map((team) => {
        const pair = `${names[`${team}1`]} / ${names[`${team}2`]}`;
        return (
          <button
            key={flash?.team === team ? `${team}-${flash.key}` : team}
            type="button"
            disabled={disabled}
            onClick={() => onPoint(team)}
            aria-label={t("score.pointFor", { pair })}
            data-testid={`point-${team}`}
            className={cn(
              "flex min-h-24 flex-col items-center justify-center gap-1 rounded-[20px] p-4 shadow-[inset_0_-6px_0_rgba(0,0,0,0.18)] transition-transform active:scale-[0.98] disabled:opacity-40 [@media(max-height:500px)]:min-h-16 [@media(max-height:500px)]:p-2",
              "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring focus-visible:ring-offset-2",
              team === "A" ? "bg-pair-a text-white" : "bg-pair-b text-on-lime",
              flash?.team === team && "motion-safe:animate-point-flash",
            )}
          >
            <span className="text-balance text-center font-bold text-[26px] leading-tight [@media(max-height:500px)]:text-xl">
              {pair}
            </span>
            <span className="font-semibold text-[15px]">+ {t("score.point")}</span>
          </button>
        );
      })}
    </div>
  );
}
