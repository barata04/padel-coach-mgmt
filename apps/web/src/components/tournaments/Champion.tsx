import { TrophyIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { TournamentView } from "@/domain/tournament";

/** The winner, once the last fixture is decided. */
export function Champion({ view }: { view: TournamentView }) {
  const { t } = useTranslation();
  const champion = view.championName();
  if (!champion) return null;
  return (
    <p
      role="status"
      data-testid="champion"
      className="flex items-center gap-3 rounded-2xl bg-lime px-4 py-3 font-bold text-on-lime"
    >
      <TrophyIcon className="size-6 shrink-0" aria-hidden="true" />
      {view.draw.social
        ? t("tournaments.winner", { name: champion })
        : t("tournaments.champion", { name: champion })}
    </p>
  );
}
