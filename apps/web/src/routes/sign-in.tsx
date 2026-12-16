import { AuthMethods } from "@padel-coach-mgmt/contracts";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { KeyRoundIcon, MailIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
        <EmailLink />
        <Link to="/setup" className="min-h-16 content-center text-center underline">
          {t("auth.setupLink")}
        </Link>
      </div>
    </>
  );
}

/** Where a magic link lands: Profile, which then suggests a passkey for this device. */
const MAGIC_LINK_CALLBACK = "/profile?suggestPasskey=1";

async function fetchAuthMethods(): Promise<AuthMethods> {
  const res = await fetch("/api/auth-methods");
  if (!res.ok) return { passkey: true, magicLink: false };
  return AuthMethods.parse(await res.json());
}

/**
 * "Email me a link" (S4 §3.6): a way back in without a passkey at hand. Shown only when the
 * server can send email. Every address gets the same answer; only the owner's gets a link.
 */
function EmailLink() {
  const { t } = useTranslation();
  const methods = useQuery({ queryKey: ["auth-methods"], queryFn: fetchAuthMethods });
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "sent" | "failed">("idle");
  if (!methods.data?.magicLink) return null;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setState("busy");
    const r = await authClient.signIn
      .magicLink({ email: email.trim(), callbackURL: MAGIC_LINK_CALLBACK })
      .catch(() => ({ error: true }));
    setState(r?.error ? "failed" : "sent");
  }

  return (
    <Card className="gap-4">
      <CardTitle>{t("auth.emailTitle")}</CardTitle>
      <p className="text-muted-foreground">{t("auth.emailBody")}</p>
      {state === "sent" ? (
        <p role="status" className="font-medium">
          {t("auth.emailSent")}
        </p>
      ) : (
        <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-3">
          <div className="grid gap-2">
            <Label htmlFor="magic-email">{t("auth.emailLabel")}</Label>
            <Input
              id="magic-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <Button
            type="submit"
            size="touch"
            variant="outline"
            disabled={state === "busy" || !email.includes("@")}
          >
            <MailIcon />
            {t("auth.emailButton")}
          </Button>
        </form>
      )}
      {state === "failed" && (
        <p role="alert" className="font-medium text-destructive">
          {t("auth.emailFailed")}
        </p>
      )}
    </Card>
  );
}
