import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { AppHeader } from "@/components/AppHeader";
import { MatchForm } from "@/components/match-form/MatchForm";
import { db } from "@/db/db";
import { createMatch } from "@/db/repo";

export const Route = createFileRoute("/matches/new")({
  component: NewMatch,
});

function NewMatch() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <>
      <AppHeader title={t("form.newTitle")} back="/" />
      <div className="mx-auto w-full max-w-3xl p-4">
        <MatchForm
          submitLabel={t("form.create")}
          onSubmit={async (input) => {
            await createMatch(db, input);
            await navigate({ to: "/" });
          }}
        />
      </div>
    </>
  );
}
