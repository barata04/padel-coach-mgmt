import { Link } from "@tanstack/react-router";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { authClient } from "@/lib/auth-client";
import { type Language, type Theme, useSettings } from "@/stores/settings";
import { useSyncStore } from "@/stores/sync";

export function SettingsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const settings = useSettings();
  const id = useId();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t("common.close")}>
        <DialogTitle>{t("settings.title")}</DialogTitle>
        <DialogDescription>{t("settings.description")}</DialogDescription>
        <div className="grid gap-2">
          <Label htmlFor={`${id}-lang`}>{t("settings.language")}</Label>
          <NativeSelect
            id={`${id}-lang`}
            value={settings.language}
            onChange={(e) => settings.set({ language: e.target.value as Language })}
          >
            <option value="pt">Português</option>
            <option value="en">English</option>
          </NativeSelect>
        </div>
        <div className="grid gap-2">
          <Label htmlFor={`${id}-theme`}>{t("settings.theme")}</Label>
          <NativeSelect
            id={`${id}-theme`}
            value={settings.theme}
            onChange={(e) => settings.set({ theme: e.target.value as Theme })}
          >
            <option value="light">{t("settings.themeLight")}</option>
            <option value="dark">{t("settings.themeDark")}</option>
          </NativeSelect>
        </div>
        <Toggle
          label={t("settings.sound")}
          checked={settings.sound}
          onChange={(sound) => settings.set({ sound })}
        />
        <Toggle
          label={t("settings.vibration")}
          checked={settings.vibration}
          onChange={(vibration) => settings.set({ vibration })}
        />
        <Account onNavigate={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-base">
      <input
        type="checkbox"
        className="size-6 accent-primary"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

/** Who is signed in, for sync (S3 D2, D9). */
function Account({ onNavigate }: { onNavigate: () => void }) {
  const { t } = useTranslation();
  const session = authClient.useSession();
  const email = session.data?.user.email;
  return (
    <section className="grid gap-2 border-t pt-4" aria-labelledby="account-heading">
      <h3 id="account-heading" className="font-semibold">
        {t("auth.account")}
      </h3>
      {email ? (
        <>
          <p className="text-muted-foreground">{t("auth.signedInAs", { email })}</p>
          <Button
            variant="outline"
            size="touch"
            onClick={() =>
              void authClient.signOut().then(() => useSyncStore.getState().requestSync())
            }
          >
            {t("auth.signOut")}
          </Button>
        </>
      ) : (
        <>
          <p className="text-muted-foreground">{t("auth.signedOut")}</p>
          <Button asChild variant="outline" size="touch">
            <Link to="/sign-in" onClick={onNavigate}>
              {t("auth.signInButton")}
            </Link>
          </Button>
        </>
      )}
    </section>
  );
}
