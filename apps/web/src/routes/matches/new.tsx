import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { AppHeader } from "@/components/AppHeader";
import { MatchForm } from "@/components/match-form/MatchForm";
import { Button } from "@/components/ui/button";
import { db } from "@/db/db";
import { createMatch } from "@/db/repo";
import { useImportMatch } from "@/hooks/useImportMatch";

export const Route = createFileRoute("/matches/new")({
  component: NewMatch,
});

function NewMatch() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // Import lives here and in Profile now (S3c §3.3); an imported match opens straight away.
  const imp = useImportMatch(
    (matchId) => void navigate({ to: "/matches/$matchId/details", params: { matchId } }),
  );
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader
        title={t("form.newTitle")}
        back="/"
        actions={
          <Button variant="outline" className="rounded-full" onClick={imp.pick}>
            {t("import.short")}
          </Button>
        }
      />
      {imp.fileInput}
      {imp.status && (
        <p role="status" className="mx-4 rounded-xl border bg-card p-3">
          {imp.status}
        </p>
      )}
      <MatchForm
        submitLabel={t("form.create")}
        onSubmit={async (input) => {
          const m = await createMatch(db, input);
          await navigate({
            to: "/matches/$matchId/details",
            params: { matchId: m.id },
            replace: true,
          });
        }}
      />
    </div>
  );
}
