// Shown in place of the point buttons when this device can't score the match (ADR-004; S3 D4,
// D5): another device scores it, offered as an explicit takeover, or some points were refused
// and wait for review.
import { Link } from "@tanstack/react-router";
import { MonitorSmartphoneIcon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { db } from "@/db/db";
import { useSyncStore } from "@/stores/sync";
import { callApi } from "@/sync/api";
import { type TakeoverResult, takeOver } from "@/sync/lease";

export function ScoredElsewhere({
  matchId,
  leaseLost,
  rejected,
}: {
  matchId: string;
  leaseLost: boolean;
  rejected: number;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Exclude<TakeoverResult, "ok"> | null>(null);

  async function onTakeOver() {
    setBusy(true);
    setError(null);
    const result = await takeOver(db, callApi, matchId);
    setBusy(false);
    if (result === "ok") {
      setOpen(false);
      return;
    }
    if (result === "unauthenticated") useSyncStore.getState().setAuthRequired(true);
    setError(result);
  }

  if (rejected > 0) {
    return (
      <section
        data-testid="scored-elsewhere"
        data-state="review"
        className="flex flex-1 flex-col items-center justify-center gap-4 p-4 text-center"
      >
        <TriangleAlertIcon className="size-10 text-destructive" aria-hidden="true" />
        <h2 className="font-bold text-2xl">{t(leaseLost ? "lease.moved" : "review.refused")}</h2>
        <p className="max-w-prose text-muted-foreground">
          {t("review.waiting", { count: rejected })}
        </p>
        <Button asChild size="touch">
          <Link to="/matches/$matchId/review" params={{ matchId }}>
            {t("review.open")}
          </Link>
        </Button>
      </section>
    );
  }

  return (
    <section
      data-testid="scored-elsewhere"
      data-state="elsewhere"
      className="flex flex-1 flex-col items-center justify-center gap-4 p-4 text-center"
    >
      <MonitorSmartphoneIcon className="size-10 text-muted-foreground" aria-hidden="true" />
      <h2 className="font-bold text-2xl">{t("lease.elsewhere")}</h2>
      <p className="max-w-prose text-muted-foreground">{t("lease.elsewhereBody")}</p>
      <Button size="touch" onClick={() => setOpen(true)}>
        {t("lease.takeOver")}
      </Button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent closeLabel={t("common.close")}>
          <DialogTitle>{t("lease.confirmTitle")}</DialogTitle>
          <DialogDescription>{t("lease.confirmBody")}</DialogDescription>
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {t(`lease.error.${error}`)}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogClose asChild>
              <Button size="touch" variant="outline" disabled={busy}>
                {t("common.cancel")}
              </Button>
            </DialogClose>
            <Button size="touch" disabled={busy} onClick={() => void onTakeOver()}>
              {t("lease.takeOver")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
