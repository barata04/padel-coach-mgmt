import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { AppHeader } from "@/components/AppHeader";
import { MatchForm } from "@/components/match-form/MatchForm";
import { db } from "@/db/db";
import { updateMatch } from "@/db/repo";
import { useMatch } from "@/hooks/useMatch";

export const Route = createFileRoute("/matches/$matchId/edit")({
  component: EditMatch,
});

function EditMatch() {
  const { t } = useTranslation();
  const { matchId } = Route.useParams();
  const view = useMatch(matchId);
  const navigate = useNavigate();
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader title={t("form.editTitle")} back="/matches" />
      {view === null && <p className="p-4">{t("match.notFound")}</p>}
      {view && view.status !== "scheduled" && (
        <p role="status" className="p-4">
          {t("form.locked")}
        </p>
      )}
      {view?.status === "scheduled" && (
        <MatchForm
          initial={view.match}
          submitLabel={t("form.save")}
          onSubmit={async (input) => {
            await updateMatch(db, matchId, input);
            await navigate({ to: "/matches/$matchId/details", params: { matchId }, replace: true });
          }}
        />
      )}
    </div>
  );
}
