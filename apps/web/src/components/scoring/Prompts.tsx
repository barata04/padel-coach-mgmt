// Prompts over the point buttons. They block scoring until answered (S2 §2), but keep the
// keyboard shortcuts working (Enter, 1/2) and the undo button available.
import type { PlayerRef, Team } from "@padel-coach-mgmt/scoring-engine";
import { ArrowLeftRightIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { pairOf } from "@/domain/match";

function Prompt({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section
      role="dialog"
      aria-labelledby={id}
      className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-background/95 p-4 text-center"
    >
      <h2 id={id} className="font-bold text-2xl">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function ChangeEndsPrompt({ onConfirm }: { onConfirm: () => void }) {
  const { t } = useTranslation();
  return (
    <Prompt id="change-ends" title={t("prompt.changeEnds")}>
      <ArrowLeftRightIcon className="size-16" aria-hidden="true" />
      <Button size="touch" className="min-w-48" onClick={onConfirm}>
        {t("prompt.ok")}
        <kbd className="ml-2 hidden rounded border px-1 font-mono text-sm sm:inline">Enter</kbd>
      </Button>
    </Prompt>
  );
}

/** Required server choice at games 1 and 2 of a set (S1 decisions 12–13). */
export function ServerChoicePrompt({
  team,
  names,
  onChoose,
}: {
  team: Team;
  names: Record<PlayerRef, string>;
  onChoose: (player: PlayerRef) => void;
}) {
  const { t } = useTranslation();
  const pair = pairOf(team);
  return (
    <Prompt
      id="server-choice"
      title={t("prompt.whoServes", { pair: `${names[pair[0]]} / ${names[pair[1]]}` })}
    >
      <div className="grid w-full max-w-xl grid-cols-2 gap-3">
        {pair.map((p, i) => (
          <Button key={p} size="touch" className="min-h-20 text-xl" onClick={() => onChoose(p)}>
            {names[p]}
            <kbd className="ml-2 hidden rounded border px-1 font-mono text-sm sm:inline">
              {i + 1}
            </kbd>
          </Button>
        ))}
      </div>
    </Prompt>
  );
}

/** Decisive point: the receiving pair chooses who receives; nothing pre-selected (decision 15). */
export function ReceiverPicker({
  team,
  names,
  selected,
  onSelect,
}: {
  team: Team;
  names: Record<PlayerRef, string>;
  selected: PlayerRef | null;
  onSelect: (player: PlayerRef | null) => void;
}) {
  const { t } = useTranslation();
  return (
    <fieldset className="flex flex-wrap items-center justify-center gap-2 border-y bg-secondary px-3 py-2 [@media(max-height:500px)]:py-1">
      <legend className="sr-only">{t("prompt.whoReceives")}</legend>
      <span aria-hidden="true" className="font-semibold">
        {t("prompt.whoReceives")}
      </span>
      {pairOf(team).map((p, i) => (
        <Button
          key={p}
          size="touch"
          variant={selected === p ? "default" : "outline"}
          aria-pressed={selected === p}
          onClick={() => onSelect(selected === p ? null : p)}
        >
          {names[p]}
          <kbd className="ml-1 hidden rounded border px-1 font-mono text-sm sm:inline">{i + 1}</kbd>
        </Button>
      ))}
    </fieldset>
  );
}
