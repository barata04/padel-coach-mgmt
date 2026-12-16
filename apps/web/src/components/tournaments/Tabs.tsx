// Tabs as pressed buttons (as on the match Stats tab), for the tournament pages.

import type { TournamentView } from "@/domain/tournament";
import { cn } from "@/lib/utils";

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: readonly { id: T; label: string }[];
  value: T;
  onChange: (t: T) => void;
  label: string;
}) {
  return (
    <fieldset className="flex gap-1.5 overflow-x-auto">
      <legend className="sr-only">{label}</legend>
      {tabs.map((x) => (
        <button
          key={x.id}
          type="button"
          aria-pressed={value === x.id}
          onClick={() => onChange(x.id)}
          className={cn(
            "h-11 shrink-0 rounded-full border px-4 font-semibold text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring",
            value === x.id && "border-primary bg-primary text-primary-foreground",
          )}
        >
          {x.label}
        </button>
      ))}
    </fieldset>
  );
}

export type TournamentTab = "fixtures" | "groups" | "bracket" | "leaderboard";

export function tabsFor(
  view: TournamentView,
  t: (
    k:
      | "tournaments.tabs.fixtures"
      | "tournaments.tabs.groups"
      | "tournaments.tabs.bracket"
      | "tournaments.tabs.rounds"
      | "tournaments.tabs.leaderboard",
  ) => string,
): { id: TournamentTab; label: string }[] {
  // Americano and Mexicano: the rounds, and the leaderboard (S8b).
  if (view.draw.social) {
    return [
      { id: "fixtures", label: t("tournaments.tabs.rounds") },
      { id: "leaderboard", label: t("tournaments.tabs.leaderboard") },
    ];
  }
  return [
    { id: "fixtures" as const, label: t("tournaments.tabs.fixtures") },
    ...(view.draw.groups.length > 0
      ? [{ id: "groups" as const, label: t("tournaments.tabs.groups") }]
      : []),
    ...(view.draw.fixtures.some((f) => f.stage === "knockout")
      ? [{ id: "bracket" as const, label: t("tournaments.tabs.bracket") }]
      : []),
  ];
}
