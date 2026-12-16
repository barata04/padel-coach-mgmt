// Tags a point after the fact, from the Points tab (S6 §2): the same event as the L2 strip, so
// the latest tag wins. Only the device that scores the match can add one (ADR-004).
import type { PlayerRef, PointOutcomeKind } from "@padel-coach-mgmt/scoring-engine";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  isServeOutcome,
  outcomesFor,
  pairForOutcome,
  type TagTarget,
} from "@/components/scoring/L2Strip";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { pairOf } from "@/domain/match";

export function TagPointDialog({
  target,
  names,
  onSave,
  onOpenChange,
}: {
  target: TagTarget | null;
  names: Record<PlayerRef, string>;
  onSave: (outcome: PointOutcomeKind, byPlayer?: PlayerRef) => void;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const [outcome, setOutcome] = useState<PointOutcomeKind | null>(null);
  const close = (o: boolean) => {
    if (!o) setOutcome(null);
    onOpenChange(o);
  };
  const save = (o: PointOutcomeKind, p?: PlayerRef) => {
    onSave(o, p);
    close(false);
  };
  return (
    <Dialog open={target !== null} onOpenChange={close}>
      <DialogContent closeLabel={t("common.close")}>
        <DialogTitle>{t("l2.tagTitle")}</DialogTitle>
        <DialogDescription>
          {outcome ? t("l2.whoTitle", { outcome: t(`l2.outcome.${outcome}`) }) : t("l2.tagHint")}
        </DialogDescription>
        {target && !outcome && (
          <div className="grid grid-cols-2 gap-2">
            {outcomesFor(target).map((o) => (
              <Button
                key={o}
                variant="outline"
                size="lg"
                onClick={() => (isServeOutcome(o) ? save(o) : setOutcome(o))}
              >
                {t(`l2.outcome.${o}`)}
              </Button>
            ))}
          </div>
        )}
        {target && outcome && (
          <div className="grid gap-2">
            <div className="grid grid-cols-2 gap-2">
              {pairOf(pairForOutcome(target, outcome)).map((p) => (
                <Button key={p} variant="outline" size="lg" onClick={() => save(outcome, p)}>
                  {names[p]}
                </Button>
              ))}
            </div>
            <Button variant="ghost" onClick={() => save(outcome)}>
              {t("l2.noPlayer")}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
