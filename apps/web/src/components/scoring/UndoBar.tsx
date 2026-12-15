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
  end,
}: {
  canUndo: boolean;
  redoVisible: boolean;
  onUndo: () => void;
  onRedo: () => void;
  start: ReactNode;
  end: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-2 border-t bg-card px-2 py-2 [@media(max-height:500px)]:py-1">
      {start}
      <Button size="touch" variant="outline" disabled={!canUndo} onClick={onUndo}>
        <UndoIcon />
        {t("score.undo")}
      </Button>
      <div role="status" className="flex flex-1 items-center justify-end gap-3">
        {redoVisible && (
          <>
            <span>{t("score.pointUndone")}</span>
            <Button size="touch" onClick={onRedo}>
              <RedoIcon />
              {t("score.redo")}
            </Button>
          </>
        )}
      </div>
      {end}
    </div>
  );
}
