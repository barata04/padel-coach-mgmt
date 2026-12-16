// Profile (S3c D8): who is signed in, the device's preferences, data and sync, passkeys and
// sign-out. Preferences are kept on this device only.
import { createFileRoute, Link } from "@tanstack/react-router";
import { KeyRoundIcon, LogInIcon, PlusIcon, UploadIcon } from "lucide-react";
import { type ReactNode, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Initials, ListCard, PageTitle, Section } from "@/components/courtside/bits";
import { NewMatchLink } from "@/components/shell/NewMatchLink";
import { SyncStatus } from "@/components/sync/SyncStatus";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { useImportMatch } from "@/hooks/useImportMatch";
import { useMatchList } from "@/hooks/useMatchList";
import { usePlayers } from "@/hooks/usePlayers";
import { authClient } from "@/lib/auth-client";
import { shortDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { type Language, type Theme, useSettings } from "@/stores/settings";
import { useSyncStore } from "@/stores/sync";

export const Route = createFileRoute("/_tabs/profile")({
  component: Profile,
  // After a magic-link sign-in (S4 §3.6): suggest a passkey for this device.
  validateSearch: (search: Record<string, unknown>): { suggestPasskey?: boolean } =>
    search.suggestPasskey === 1 || search.suggestPasskey === "1" || search.suggestPasskey === true
      ? { suggestPasskey: true }
      : {},
});

const THEMES: readonly Theme[] = ["light", "dark", "auto"];

function Profile() {
  const { t } = useTranslation();
  const session = authClient.useSession();
  const user = session.data?.user;
  const { suggestPasskey } = Route.useSearch();
  const matches = useMatchList();
  const players = usePlayers();
  const points = useMemo(() => (matches ?? []).reduce((n, m) => n + m.facts.points, 0), [matches]);
  const imp = useImportMatch();

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 pt-4 pb-6 xl:px-8 xl:pt-7">
      <div className="mx-1 flex items-center gap-2">
        <PageTitle className="flex-1">{t("tabs.profile")}</PageTitle>
        <NewMatchLink />
      </div>

      <section
        aria-label={t("profile.account")}
        className="flex flex-col gap-3.5 rounded-3xl bg-night p-4 text-night-text dark:ring-1 dark:ring-border"
      >
        <div className="flex items-center gap-3.5">
          <Initials
            name={user?.name || user?.email || ""}
            className="size-14 bg-lime font-display text-on-lime text-xl"
          />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate font-bold text-lg">
              {user ? user.name || user.email : t("profile.signedOut")}
            </span>
            <span className="text-night-muted text-sm">
              {user ? t("profile.signedInAs", { email: user.email }) : t("profile.signedOutHint")}
            </span>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Count value={matches?.length ?? 0} label={t("profile.counts.matches")} />
          <Count value={players?.length ?? 0} label={t("profile.counts.players")} />
          <Count value={points} label={t("profile.counts.points")} />
        </div>
      </section>

      <Preferences />

      <Section title={t("profile.data")} headingId="h-data">
        <ListCard>
          <Row label={t("profile.sync")}>
            <SyncStatus />
          </Row>
          <button
            type="button"
            onClick={imp.pick}
            className="flex min-h-14 items-center justify-between gap-3 px-3.5 text-left font-semibold text-[15px] outline-none hover:bg-raised/50 focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-inset"
          >
            <span className="flex items-center gap-2">
              <UploadIcon className="size-4" aria-hidden="true" />
              {t("import.action")}
            </span>
            <span className="font-normal text-muted-foreground">JSON ›</span>
          </button>
          {imp.fileInput}
          {imp.status && (
            <p role="status" className="px-3.5 py-3 text-sm">
              {imp.status}
            </p>
          )}
          {user && <Passkeys suggest={suggestPasskey === true} />}
        </ListCard>
      </Section>

      {user ? (
        <Button
          variant="outline"
          size="touch"
          className="text-destructive"
          onClick={() =>
            void authClient.signOut().then(() => useSyncStore.getState().requestSync())
          }
        >
          {t("auth.signOut")}
        </Button>
      ) : (
        <Button asChild size="touch">
          <Link to="/sign-in">
            <LogInIcon />
            {t("auth.signInButton")}
          </Link>
        </Button>
      )}
    </div>
  );
}

function Count({ value, label }: { value: number; label: string }) {
  return (
    <span className="flex flex-col rounded-2xl bg-night-raised p-2.5">
      <span className="font-bold font-display text-xl tabular-nums">{value}</span>
      <span className="text-night-muted text-xs">{label}</span>
    </span>
  );
}

function Row({
  label,
  children,
  htmlFor,
}: {
  label: string;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3.5 py-2 text-[15px]">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="font-semibold">
          {label}
        </label>
      ) : (
        <span className="font-semibold">{label}</span>
      )}
      {children}
    </div>
  );
}

function Preferences() {
  const { t } = useTranslation();
  const settings = useSettings();
  const id = useId();
  return (
    <Section title={t("profile.preferences")} headingId="h-prefs">
      <ListCard>
        <Row label={t("settings.language")} htmlFor={`${id}-lang`}>
          <NativeSelect
            id={`${id}-lang`}
            value={settings.language}
            onChange={(e) => settings.set({ language: e.target.value as Language })}
            className="w-auto"
          >
            <option value="pt">Português</option>
            <option value="en">English</option>
          </NativeSelect>
        </Row>
        <Row label={t("settings.theme")}>
          <div
            role="radiogroup"
            aria-label={t("settings.theme")}
            className="flex gap-0.5 rounded-xl bg-raised p-1"
          >
            {THEMES.map((theme) => (
              // biome-ignore lint/a11y/useSemanticElements: a segmented control, styled as one
              <button
                key={theme}
                type="button"
                role="radio"
                aria-checked={settings.theme === theme}
                onClick={() => settings.set({ theme })}
                className={cn(
                  "h-11 rounded-lg px-3 font-bold text-muted-foreground text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring",
                  settings.theme === theme && "bg-card text-foreground shadow-sm",
                )}
              >
                {t(`settings.themes.${theme}`)}
              </button>
            ))}
          </div>
        </Row>
        <Switch
          label={t("settings.sound")}
          checked={settings.sound}
          onChange={(sound) => settings.set({ sound })}
        />
        <Switch
          label={t("settings.vibration")}
          checked={settings.vibration}
          onChange={(vibration) => settings.set({ vibration })}
        />
      </ListCard>
    </Section>
  );
}

function Switch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-3 px-3.5 text-[15px]">
      <span className="font-semibold">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={cn(
          "flex h-8 w-14 shrink-0 rounded-full p-1 outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring",
          checked ? "justify-end bg-success" : "justify-start bg-input",
        )}
      >
        <span className="size-6 rounded-full bg-white shadow-sm" />
      </button>
    </div>
  );
}

/** The account's passkeys, and adding one on this device (S3c D8). */
function Passkeys({ suggest }: { suggest: boolean }) {
  const { t, i18n } = useTranslation();
  const list = authClient.useListPasskeys();
  const [error, setError] = useState(false);
  const [adding, setAdding] = useState(false);

  async function add() {
    setAdding(true);
    setError(false);
    const r = await authClient.passkey.addPasskey().catch(() => ({ error: true }));
    setAdding(false);
    if (r?.error) setError(true);
  }

  return (
    <div className="flex flex-col gap-2 px-3.5 py-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-[15px]">{t("profile.passkeys")}</span>
        <Button variant="outline" size="default" onClick={() => void add()} disabled={adding}>
          <PlusIcon />
          {t("profile.addPasskey")}
        </Button>
      </div>
      {suggest && (
        <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">
          {t("profile.suggestPasskey")}
        </p>
      )}
      <ul className="flex flex-col gap-1 text-sm">
        {list.data?.map((p) => (
          <li key={p.id} className="flex items-center gap-2 text-muted-foreground">
            <KeyRoundIcon className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {p.name ||
                t(
                  p.deviceType === "multiDevice"
                    ? "profile.syncedPasskey"
                    : "profile.devicePasskey",
                )}
            </span>
            <span className="ml-auto shrink-0">
              {t("profile.added", { date: shortDate(new Date(p.createdAt), i18n.language) })}
            </span>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {t("profile.addPasskeyFailed")}
        </p>
      )}
    </div>
  );
}
