// "Show on TV" (S10 §3, D4): the venue TV's link for a shared match or tournament, set up here
// because a TV has no keyboard, with a QR code to open it on a device that casts to the TV.
import { CopyIcon, ExternalLinkIcon } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { renderSVG } from "uqr";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { type TvOptions, tvUrl } from "@/display/options";

export function ShowOnTv({ kind, shareId }: { kind: "match" | "tournament"; shareId: string }) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [o, setO] = useState<TvOptions>({
    lang: i18n.language === "pt" ? "pt" : "en",
    theme: "dark",
    stats: false,
    courts: 4,
    qr: true,
  });
  const [copied, setCopied] = useState(false);
  const link = tvUrl(window.location.origin, kind, shareId, o);
  // renderSVG draws modules only; the link is never inserted as markup.
  const qr = useMemo(() => renderSVG(link, { border: 2 }), [link]);
  const set = (patch: Partial<TvOptions>) => {
    setO({ ...o, ...patch });
    setCopied(false);
  };
  return (
    <fieldset className="grid gap-2" data-testid="show-on-tv">
      <legend className="mb-1 font-semibold">{t("tv.title")}</legend>
      <p className="text-muted-foreground text-sm">{t(`tv.hint.${kind}`)}</p>
      <div className="grid grid-cols-2 gap-2">
        <Label className="grid gap-1">
          {t("share.language")}
          <NativeSelect
            value={o.lang}
            onChange={(e) => set({ lang: e.target.value as TvOptions["lang"] })}
          >
            <option value="pt">Português</option>
            <option value="en">English</option>
          </NativeSelect>
        </Label>
        <Label className="grid gap-1">
          {t("share.theme")}
          <NativeSelect
            value={o.theme}
            onChange={(e) => set({ theme: e.target.value as TvOptions["theme"] })}
          >
            <option value="dark">{t("settings.themes.dark")}</option>
            <option value="light">{t("settings.themes.light")}</option>
          </NativeSelect>
        </Label>
        {kind === "tournament" && (
          <Label className="grid gap-1">
            {t("tv.courts")}
            <NativeSelect
              value={o.courts}
              onChange={(e) => set({ courts: Number(e.target.value) })}
            >
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </NativeSelect>
          </Label>
        )}
      </div>
      {kind === "match" && (
        <Label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="size-5"
            checked={o.stats}
            onChange={(e) => set({ stats: e.target.checked })}
          />
          {t("tv.stats")}
        </Label>
      )}
      <Label className="flex items-center gap-2">
        <input
          type="checkbox"
          className="size-5"
          checked={o.qr}
          onChange={(e) => set({ qr: e.target.checked })}
        />
        {t("tv.qrOnTv")}
      </Label>
      <div className="flex gap-2">
        <Input
          id={`${id}-tv`}
          readOnly
          value={link}
          aria-label={t("tv.link")}
          onFocus={(e) => e.target.select()}
        />
        <Button
          variant="outline"
          aria-label={t("tv.copy")}
          onClick={() =>
            void navigator.clipboard?.writeText(link).then(
              () => setCopied(true),
              () => {},
            )
          }
        >
          <CopyIcon />
        </Button>
        <Button variant="outline" asChild>
          <a href={link} target="_blank" rel="noopener" aria-label={t("tv.open")}>
            <ExternalLinkIcon />
          </a>
        </Button>
      </div>
      <div
        role="img"
        aria-label={t("tv.qr")}
        className="size-32 rounded-lg bg-white p-1 [&_svg]:size-full"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: uqr's SVG draws modules only
        dangerouslySetInnerHTML={{ __html: qr }}
      />
      {copied && (
        <p role="status" className="text-sm">
          {t("tv.copied")}
        </p>
      )}
    </fieldset>
  );
}
