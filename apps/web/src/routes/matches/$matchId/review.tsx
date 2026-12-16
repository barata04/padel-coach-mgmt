// Review of the points the server refused (S3 D5): never merged and never retried. The owner can
// export them as JSON, then discard them from this device so the match can sync again.
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { DownloadIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { db, type LocalEvent } from "@/db/db";
import { discardRejected, exportMatch } from "@/db/repo";
import { useMatch } from "@/hooks/useMatch";
import { downloadJson } from "@/lib/download";
import { useSyncStore } from "@/stores/sync";

export const Route = createFileRoute("/matches/$matchId/review")({
  component: ReviewRejected,
});

function ReviewRejected() {
  const { t, i18n } = useTranslation();
  const { matchId } = Route.useParams();
  const view = useMatch(matchId);
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);

  if (view === undefined) return null;
  if (view === null) return <p className="p-4">{t("match.notFound")}</p>;
  const rejected = (view.events as readonly LocalEvent[]).filter((e) => e.sync === "rejected");
  const time = new Intl.DateTimeFormat(i18n.language, { dateStyle: "short", timeStyle: "medium" });

  async function onExport() {
    const file = await exportMatch(db, matchId);
    downloadJson(`padel-match-${matchId.slice(0, 8)}-refused.json`, file);
  }

  async function onDiscard() {
    await discardRejected(db, matchId);
    setConfirm(false);
    useSyncStore.getState().requestSync(); // catch up with the server's log
    await navigate({ to: "/matches/$matchId", params: { matchId }, replace: true });
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader title={t("review.title")} back="/matches" />
      <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-4">
        <p>{t(view.leaseLost ? "review.introMoved" : "review.introRefused")}</p>
        {rejected.length === 0 ? (
          <p role="status" className="rounded-md border bg-secondary p-3">
            {t("review.none")}
          </p>
        ) : (
          <Card className="gap-0 p-0">
            <ul data-testid="rejected-events" className="divide-y">
              {rejected.map((e) => (
                <li key={e.seq} className="flex flex-col gap-0.5 p-3">
                  <span className="font-medium">
                    {t(`review.event.${e.event.type}`, { defaultValue: e.event.type })}
                  </span>
                  <span className="text-muted-foreground text-sm">
                    {time.format(new Date(e.createdAt))} ·{" "}
                    {t(`review.reason.${e.rejection?.code.split(":")[0] ?? "unknown"}`, {
                      defaultValue: e.rejection?.message ?? "",
                    })}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="touch" variant="outline" onClick={() => void onExport()}>
            <DownloadIcon />
            {t("review.export")}
          </Button>
          <Button
            size="touch"
            variant="destructive"
            disabled={rejected.length === 0}
            onClick={() => setConfirm(true)}
          >
            <Trash2Icon />
            {t("review.discard")}
          </Button>
        </div>
      </main>
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent closeLabel={t("common.close")}>
          <DialogTitle>{t("review.discardTitle", { count: rejected.length })}</DialogTitle>
          <DialogDescription>{t("review.discardBody")}</DialogDescription>
          <div className="flex flex-wrap justify-end gap-2">
            <DialogClose asChild>
              <Button size="touch" variant="outline">
                {t("common.cancel")}
              </Button>
            </DialogClose>
            <Button size="touch" variant="destructive" onClick={() => void onDiscard()}>
              {t("review.discard")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
