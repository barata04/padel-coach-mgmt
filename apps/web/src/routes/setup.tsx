// The owner's first passkey, registered with the one-time setup token from the server log (S3 D2).
import { SETUP_TOKEN_CONTEXT_PREFIX } from "@padel-coach-mgmt/contracts";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { useSyncStore } from "@/stores/sync";

export const Route = createFileRoute("/setup")({
  component: Setup,
});

function Setup() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [token, setToken] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!token.trim()) return;
    setBusy(true);
    setFailed(false);
    const r = await authClient.passkey
      .addPasskey({
        context: `${SETUP_TOKEN_CONTEXT_PREFIX}${token.trim()}`,
        createSession: true,
        name: navigator.platform || "Passkey",
      })
      .catch(() => ({ error: true }));
    setBusy(false);
    if (!r || r.error) {
      setFailed(true);
      return;
    }
    useSyncStore.getState().setAuthRequired(false);
    useSyncStore.getState().requestSync();
    await authClient.getSession();
    await navigate({ to: "/" });
  }

  return (
    <>
      <AppHeader title={t("auth.setupTitle")} back="/" />
      <div className="mx-auto flex w-full max-w-md flex-col gap-4 p-4">
        <Card className="gap-4">
          <CardTitle>{t("auth.setupTitle")}</CardTitle>
          <p className="text-muted-foreground">{t("auth.setupBody")}</p>
          <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-3">
            <div className="grid gap-2">
              <Label htmlFor="setup-token">{t("auth.tokenLabel")}</Label>
              <Input
                id="setup-token"
                value={token}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setToken(e.target.value)}
              />
            </div>
            <Button type="submit" size="touch" disabled={busy || !token.trim()}>
              {t("auth.setupButton")}
            </Button>
          </form>
          {failed && (
            <p role="alert" className="font-medium text-destructive">
              {t("auth.setupFailed")}
            </p>
          )}
        </Card>
      </div>
    </>
  );
}
