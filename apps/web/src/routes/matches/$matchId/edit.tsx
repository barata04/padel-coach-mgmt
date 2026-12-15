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
    <>
      <AppHeader title={t("form.editTitle")} back="/" />
      <div className="mx-auto w-full max-w-3xl p-4">
        {view === null && <p>{t("match.notFound")}</p>}
        {view && view.status !== "scheduled" && <p role="status">{t("form.locked")}</p>}
        {view?.status === "scheduled" && (
          <MatchForm
            initial={view.match}
            submitLabel={t("form.save")}
            onSubmit={async (input) => {
              await updateMatch(db, matchId, input);
              await navigate({ to: "/" });
            }}
          />
        )}
      </div>
    </>
  );
}
