import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { KeyRoundIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { authClient } from "@/lib/auth-client";
import { useSyncStore } from "@/stores/sync";

export const Route = createFileRoute("/sign-in")({
  component: SignIn,
});

function SignIn() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  async function signIn() {
    setBusy(true);
    setFailed(false);
    const r = await authClient.signIn.passkey().catch(() => ({ error: true }));
    setBusy(false);
    if (r?.error) {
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
      <AppHeader title={t("auth.signInTitle")} back="/" />
      <div className="mx-auto flex w-full max-w-md flex-col gap-4 p-4">
        <Card className="gap-4">
          <CardTitle>{t("auth.signInTitle")}</CardTitle>
          <p className="text-muted-foreground">{t("auth.signInBody")}</p>
          <Button size="touch" disabled={busy} onClick={() => void signIn()}>
            <KeyRoundIcon />
            {t("auth.signInButton")}
          </Button>
          {failed && (
            <p role="alert" className="font-medium text-destructive">
              {t("auth.signInFailed")}
            </p>
          )}
        </Card>
        <Link to="/setup" className="min-h-16 content-center text-center underline">
          {t("auth.setupLink")}
        </Link>
      </div>
    </>
  );
}
