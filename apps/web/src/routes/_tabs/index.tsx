import { createFileRoute, Link } from "@tanstack/react-router";
import { PlusIcon, UploadIcon, UsersIcon } from "lucide-react";
import { type ChangeEvent, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppHeader } from "@/components/AppHeader";
import { DeleteMatchButton } from "@/components/DeleteMatchButton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { db } from "@/db/db";
import { importMatch } from "@/db/repo";
import { presetOf, scoreText } from "@/domain/format";
import type { MatchStatus } from "@/domain/match";
import { type MatchListItem, useMatchList } from "@/hooks/useMatchList";

export const Route = createFileRoute("/")({
  component: Home,
});

const SECTIONS: readonly MatchStatus[] = ["live", "scheduled", "finished"];

function Home() {
  const { t } = useTranslation();
  const matches = useMatchList();
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  async function onImport(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    let data: unknown;
    try {
      data = JSON.parse(await file.text());
    } catch {
      setImportStatus(t("import.invalidFile"));
      return;
    }
    const r = await importMatch(db, data);
    if (r.ok) setImportStatus(r.asCopy ? t("import.importedAsCopy") : t("import.imported"));
    else setImportStatus(t(r.reason === "invalid_file" ? "import.invalidFile" : "import.badLog"));
  }

  return (
    <>
      <AppHeader title={t("app.title")} />
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4">
        <div className="flex flex-wrap gap-3">
          <Button asChild size="touch">
            <Link to="/matches/new">
              <PlusIcon />
              {t("home.newMatch")}
            </Link>
          </Button>
          <Button asChild size="touch" variant="outline">
            <Link to="/players">
              <UsersIcon />
              {t("players.title")}
            </Link>
          </Button>
          <Button size="touch" variant="outline" onClick={() => fileInput.current?.click()}>
            <UploadIcon />
            {t("import.action")}
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            className="hidden"
            data-testid="import-input"
            onChange={(e) => void onImport(e)}
          />
        </div>
        {importStatus && (
          <p role="status" className="rounded-md border bg-secondary p-3">
            {importStatus}
          </p>
        )}
        {matches?.length === 0 && <p className="text-muted-foreground">{t("home.empty")}</p>}
        {SECTIONS.map((status) => {
          const items = matches?.filter((m) => m.status === status) ?? [];
          if (items.length === 0) return null;
          return (
            <section key={status} className="flex flex-col gap-3" aria-labelledby={`h-${status}`}>
              <h2 id={`h-${status}`} className="font-semibold text-lg">
                {t(`home.section.${status}`)}
              </h2>
              {items.map((item) => (
                <MatchCard key={item.match.id} item={item} />
              ))}
            </section>
          );
        })}
      </div>
    </>
  );
}

function MatchCard({ item }: { item: MatchListItem }) {
  const { t } = useTranslation();
  const { match, status, state, pairNames, elsewhere, needsReview } = item;
  const preset = presetOf(match.format);
  const winner = state.winner ? pairNames[state.winner] : null;
  return (
    <Card data-testid="match-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold">{pairNames.A}</p>
          <p className="text-muted-foreground text-sm">{t("common.vs")}</p>
          <p className="font-semibold">{pairNames.B}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Badge variant="outline">{t(`presets.${preset}`)}</Badge>
          {needsReview ? (
            <Badge variant="destructive">{t("home.needsReview")}</Badge>
          ) : (
            elsewhere && <Badge variant="secondary">{t("home.elsewhere")}</Badge>
          )}
          {status !== "scheduled" && (
            <span className="font-mono text-lg tabular-nums">{scoreText(state)}</span>
          )}
          {winner && <span className="text-sm">{t("summary.winner", { name: winner })}</span>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {status === "scheduled" && (
          <>
            <Button asChild size="touch">
              <Link to="/matches/$matchId/start" params={{ matchId: match.id }}>
                {t("home.start")}
              </Link>
            </Button>
            <Button asChild size="touch" variant="outline">
              <Link to="/matches/$matchId/edit" params={{ matchId: match.id }}>
                {t("home.edit")}
              </Link>
            </Button>
          </>
        )}
        {status === "live" && (
          <Button asChild size="touch">
            <Link to="/matches/$matchId" params={{ matchId: match.id }}>
              {t(elsewhere || needsReview ? "home.view" : "home.continue")}
            </Link>
          </Button>
        )}
        {status === "finished" && (
          <Button asChild size="touch" variant="outline">
            <Link to="/matches/$matchId/summary" params={{ matchId: match.id }}>
              {t("home.summary")}
            </Link>
          </Button>
        )}
        {status !== "live" && <DeleteMatchButton matchId={match.id} />}
      </div>
    </Card>
  );
}
