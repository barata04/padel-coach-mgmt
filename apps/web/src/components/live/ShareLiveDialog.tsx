// Share live (S5 §2, ADR-026): a public link to follow the match, and an OBS overlay link.
// Sharing is server state: it needs the network and a synced match, like the link itself.
import { ShareState } from "@padel-coach-mgmt/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CopyIcon, Share2Icon } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { ShowOnTv } from "./ShowOnTv";

type Problem = "offline" | "signin" | "notSynced" | "failed";

class ShareError extends Error {
  constructor(readonly problem: Problem) {
    super(problem);
  }
}

async function shareCall(matchId: string, enabled?: boolean): Promise<ShareState> {
  if (!navigator.onLine) throw new ShareError("offline");
  const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/share`, {
    method: enabled === undefined ? "GET" : "PUT",
    headers: enabled === undefined ? {} : { "content-type": "application/json" },
    ...(enabled === undefined ? {} : { body: JSON.stringify({ enabled }) }),
  }).catch(() => {
    throw new ShareError("offline");
  });
  if (res.status === 401 || res.status === 403) throw new ShareError("signin");
  if (res.status === 404) throw new ShareError("notSynced");
  if (!res.ok) throw new ShareError("failed");
  return ShareState.parse(await res.json());
}

export interface OverlayOptions {
  readonly layout: "bug" | "bar";
  readonly pos: "tl" | "tr" | "bl" | "br";
  readonly theme: "dark" | "light";
  readonly lang: "pt" | "en";
  readonly sets: boolean;
}

export function overlayUrl(origin: string, shareId: string, o: OverlayOptions): string {
  const q = new URLSearchParams({ layout: o.layout, theme: o.theme, lang: o.lang });
  if (o.layout === "bug") q.set("pos", o.pos);
  q.set("sets", o.sets ? "1" : "0");
  return `${origin}/overlay/${shareId}?${q}`;
}

export function ShareLiveDialog({
  matchId,
  open,
  onOpenChange,
}: {
  matchId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const client = useQueryClient();
  const key = ["share", matchId];
  const state = useQuery({
    queryKey: key,
    queryFn: () => shareCall(matchId),
    enabled: open,
    retry: false,
  });
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => shareCall(matchId, enabled),
    onSuccess: (data) => client.setQueryData(key, data),
  });
  const [confirmOff, setConfirmOff] = useState(false);
  const [copied, setCopied] = useState<"link" | "overlay" | null>(null);
  const [overlay, setOverlay] = useState<OverlayOptions>({
    layout: "bug",
    pos: "tl",
    theme: "dark",
    lang: i18n.language === "en" ? "en" : "pt",
    sets: true,
  });

  const shareId = state.data?.shareId ?? null;
  const origin = window.location.origin;
  const link = shareId ? `${origin}/live/${shareId}` : "";
  const overlayLink = shareId ? overlayUrl(origin, shareId, overlay) : "";
  const error = (state.error ?? toggle.error) as ShareError | null;
  const busy = state.isLoading || toggle.isPending;

  async function copy(text: string, what: "link" | "overlay") {
    await navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(what);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setConfirmOff(false);
        setCopied(null);
        onOpenChange(o);
      }}
    >
      <DialogContent closeLabel={t("common.close")}>
        <DialogTitle>{t("share.title")}</DialogTitle>
        <DialogDescription>{t("share.description")}</DialogDescription>

        <div className="flex items-center justify-between gap-3">
          <span id={`${id}-switch`} className="font-semibold">
            {t("share.switch")}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={shareId !== null}
            aria-labelledby={`${id}-switch`}
            disabled={busy || (state.isError && !shareId)}
            onClick={() => {
              if (shareId) setConfirmOff(true);
              else toggle.mutate(true);
            }}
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

        {confirmOff && (
          <div
            role="alertdialog"
            aria-labelledby={`${id}-off`}
            className="grid gap-2 rounded-xl border p-3"
          >
            <p id={`${id}-off`}>{t("share.confirmOff")}</p>
            <div className="flex gap-2">
              <Button
                variant="destructive"
                onClick={() => {
                  setConfirmOff(false);
                  toggle.mutate(false);
                }}
              >
                {t("share.turnOff")}
              </Button>
              <Button variant="outline" onClick={() => setConfirmOff(false)}>
                {t("common.cancel")}
              </Button>
            </div>
          </div>
        )}

        {shareId && !confirmOff && (
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor={`${id}-link`}>{t("share.link")}</Label>
              <div className="flex gap-2">
                <Input id={`${id}-link`} readOnly value={link} onFocus={(e) => e.target.select()} />
                <Button
                  variant="outline"
                  onClick={() => void copy(link, "link")}
                  aria-label={t("share.copy")}
                >
                  <CopyIcon />
                </Button>
                {"share" in navigator && (
                  <Button
                    variant="outline"
                    aria-label={t("share.shareSheet")}
                    onClick={() =>
                      void navigator.share({ url: link, title: t("share.title") }).catch(() => {})
                    }
                  >
                    <Share2Icon />
                  </Button>
                )}
              </div>
              <p className="text-muted-foreground text-sm">{t("share.public")}</p>
            </div>

            <fieldset className="grid gap-2">
              <legend className="mb-1 font-semibold">{t("share.overlay")}</legend>
              <div className="grid grid-cols-2 gap-2">
                <Label className="grid gap-1">
                  {t("share.layout")}
                  <NativeSelect
                    value={overlay.layout}
                    onChange={(e) =>
                      setOverlay({ ...overlay, layout: e.target.value as OverlayOptions["layout"] })
                    }
                  >
                    <option value="bug">{t("share.layouts.bug")}</option>
                    <option value="bar">{t("share.layouts.bar")}</option>
                  </NativeSelect>
                </Label>
                {overlay.layout === "bug" && (
                  <Label className="grid gap-1">
                    {t("share.position")}
                    <NativeSelect
                      value={overlay.pos}
                      onChange={(e) =>
                        setOverlay({ ...overlay, pos: e.target.value as OverlayOptions["pos"] })
                      }
                    >
                      {(["tl", "tr", "bl", "br"] as const).map((p) => (
                        <option key={p} value={p}>
                          {t(`share.positions.${p}`)}
                        </option>
                      ))}
                    </NativeSelect>
                  </Label>
                )}
                <Label className="grid gap-1">
                  {t("share.theme")}
                  <NativeSelect
                    value={overlay.theme}
                    onChange={(e) =>
                      setOverlay({ ...overlay, theme: e.target.value as OverlayOptions["theme"] })
                    }
                  >
                    <option value="dark">{t("settings.themes.dark")}</option>
                    <option value="light">{t("settings.themes.light")}</option>
                  </NativeSelect>
                </Label>
                <Label className="grid gap-1">
                  {t("share.language")}
                  <NativeSelect
                    value={overlay.lang}
                    onChange={(e) =>
                      setOverlay({ ...overlay, lang: e.target.value as OverlayOptions["lang"] })
                    }
                  >
                    <option value="pt">Português</option>
                    <option value="en">English</option>
                  </NativeSelect>
                </Label>
              </div>
              <Label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="size-5"
                  checked={overlay.sets}
                  onChange={(e) => setOverlay({ ...overlay, sets: e.target.checked })}
                />
                {t("share.showSets")}
              </Label>
              <div className="flex gap-2">
                <Input
                  readOnly
                  value={overlayLink}
                  aria-label={t("share.overlayLink")}
                  onFocus={(e) => e.target.select()}
                />
                <Button
                  variant="outline"
                  onClick={() => void copy(overlayLink, "overlay")}
                  aria-label={t("share.copyOverlay")}
                >
                  <CopyIcon />
                </Button>
              </div>
            </fieldset>
            <ShowOnTv kind="match" shareId={shareId} />
            {copied && (
              <p role="status" className="text-sm">
                {t("share.copied")}
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
