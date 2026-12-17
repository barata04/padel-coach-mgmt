// Share a tournament (S8 D9, ADR-026): one public link for the draw, standings and scores. Its
// matches are shared with it, so each fixture links to its live scoreboard. Server state: needs
// the network and a synced tournament.
import { TournamentShareState } from "@padel-coach-mgmt/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CopyIcon } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ShowOnTv } from "@/components/live/ShowOnTv";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Problem = "offline" | "signin" | "notSynced" | "failed";
class ShareError extends Error {
  constructor(readonly problem: Problem) {
    super(problem);
  }
}

async function call(id: string, enabled?: boolean) {
  if (!navigator.onLine) throw new ShareError("offline");
  const res = await fetch(`/api/tournaments/${encodeURIComponent(id)}/share`, {
    method: enabled === undefined ? "GET" : "PUT",
    headers: enabled === undefined ? {} : { "content-type": "application/json" },
    ...(enabled === undefined ? {} : { body: JSON.stringify({ enabled }) }),
  }).catch(() => {
    throw new ShareError("offline");
  });
  if (res.status === 401 || res.status === 403) throw new ShareError("signin");
  if (res.status === 404) throw new ShareError("notSynced");
  if (!res.ok) throw new ShareError("failed");
  return TournamentShareState.parse(await res.json());
}

export function TournamentShareDialog({
  tournamentId,
  open,
  onOpenChange,
}: {
  tournamentId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const client = useQueryClient();
  const key = ["tournament-share", tournamentId];
  const state = useQuery({
    queryKey: key,
    queryFn: () => call(tournamentId),
    enabled: open,
    retry: false,
  });
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => call(tournamentId, enabled),
    onSuccess: (data) => client.setQueryData(key, data),
  });
  const [copied, setCopied] = useState(false);
  const shareId = state.data?.shareId ?? null;
  const link = shareId ? `${window.location.origin}/t/${shareId}` : "";
  const error = (state.error ?? toggle.error) as ShareError | null;
  const busy = state.isLoading || toggle.isPending;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setCopied(false);
        onOpenChange(o);
      }}
    >
      <DialogContent closeLabel={t("common.close")}>
        <DialogTitle>{t("tournaments.share.title")}</DialogTitle>
        <DialogDescription>{t("tournaments.share.description")}</DialogDescription>
        <div className="flex items-center justify-between gap-3">
          <span id={`${id}-switch`} className="font-semibold">
            {t("tournaments.share.switch")}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={shareId !== null}
            aria-labelledby={`${id}-switch`}
            disabled={busy || (state.isError && !shareId)}
            onClick={() => toggle.mutate(shareId === null)}
            className="relative h-8 w-14 shrink-0 rounded-full bg-muted transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-50 aria-checked:bg-lime"
          >
            <span className="absolute top-1 left-1 size-6 rounded-full bg-white shadow-sm transition-transform in-aria-checked:translate-x-6" />
          </button>
        </div>
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {t(`share.error.${error.problem ?? "failed"}`)}
          </p>
        )}
        {shareId && (
          <div className="grid gap-2">
            <Label htmlFor={`${id}-link`}>{t("share.link")}</Label>
            <div className="flex gap-2">
              <Input id={`${id}-link`} readOnly value={link} onFocus={(e) => e.target.select()} />
              <Button
                variant="outline"
                aria-label={t("share.copy")}
                onClick={() =>
                  void navigator.clipboard?.writeText(link).then(
                    () => setCopied(true),
                    () => {},
                  )
                }
              >
                <CopyIcon />
              </Button>
            </div>
            <p className="text-muted-foreground text-sm">{t("tournaments.share.public")}</p>
            {copied && (
              <p role="status" className="text-sm">
                {t("share.copied")}
              </p>
            )}
            <ShowOnTv kind="tournament" shareId={shareId} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
