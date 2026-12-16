// Tags one point after the fact, from the Points tab (S6 §2): the same strip and event as the
// scorer's, so the latest tag wins; at L3 it also asks the shot and the zone (S9a). Only the
// device that scores the match can add one (ADR-004).
import type { PlayerRef } from "@padel-coach-mgmt/scoring-engine";
import { useTranslation } from "react-i18next";
import { L2Strip, type TagTarget } from "@/components/scoring/L2Strip";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { useTagFlow } from "@/hooks/useTagFlow";

export function TagPointDialog({
  flow,
  names,
}: {
  flow: ReturnType<typeof useTagFlow>;
  names: Record<PlayerRef, string>;
}) {
  const { t } = useTranslation();
  const target: TagTarget | null = flow.tag;
  return (
    <Dialog open={target !== null} onOpenChange={(o) => !o && flow.clear()}>
      <DialogContent closeLabel={t("common.close")}>
        <DialogTitle>{t("l2.tagTitle")}</DialogTitle>
        <DialogDescription>{t("l2.tagHint")}</DialogDescription>
        {target && <L2Strip target={target} names={names} {...flow.strip} />}
      </DialogContent>
    </Dialog>
  );
}
