import { RedoIcon, UndoIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

/**
 * The bottom bar: back, Undo (always available), the 5-second Redo bar after an undone point
 * (S2 D3), and the match menu.
 */
export function UndoBar({
  canUndo,
  redoVisible,
  onUndo,
  onRedo,
  start,
  middle,
  end,
}: {
  canUndo: boolean;
  redoVisible: boolean;
  onUndo: () => void;
  onRedo: () => void;
  start: ReactNode;
  /** The sync status; the Redo bar takes its place while it shows. */
  middle?: ReactNode;
  end: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-2 px-3 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))] [@media(max-height:500px)]:pb-2">
      {start}
      <Button
        size="touch"
        variant="outline"
        className="flex-1 border-border bg-card sm:max-w-56"
        disabled={!canUndo}
        onClick={onUndo}
      >
        <UndoIcon />
        {t("score.undo")}
      </Button>
      <div role="status" className="flex flex-1 items-center justify-end gap-2">
        {redoVisible && (
          <>
            <span className="text-sm leading-tight">{t("score.pointUndone")}</span>
            <Button size="touch" onClick={onRedo}>
              <RedoIcon />
              {t("score.redo")}
            </Button>
          </>
        )}
      </div>
      {!redoVisible && middle}
      {end}
    </div>
  );
}
