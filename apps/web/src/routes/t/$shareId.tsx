// The public tournament page (S8 D9): anyone with the link follows the draw, standings, bracket
// and scores, without an account. In the browser's language, never indexed (S5 D9, D10). The
// stream sends the whole view again whenever something changes; it ends when sharing stops.
import { PublicTournament } from "@padel-coach-mgmt/contracts";
import { createFileRoute } from "@tanstack/react-router";
import { RadioIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { I18nextProvider, useTranslation } from "react-i18next";
import { Bracket } from "@/components/tournaments/Bracket";
import { Champion } from "@/components/tournaments/Champion";
import { FixtureList } from "@/components/tournaments/FixtureList";
import { GroupTables } from "@/components/tournaments/GroupTables";
import { Leaderboard } from "@/components/tournaments/Leaderboard";
import { Tabs, type TournamentTab, tabsFor } from "@/components/tournaments/Tabs";
import { publicView } from "@/domain/tournament";

export const Route = createFileRoute("/t/$shareId")({
  component: PublicTournamentPage,
});

function browserLanguage(langs: readonly string[] = navigator.languages ?? []): "pt" | "en" {
  const first = langs.find((l) => /^(pt|en)\b/i.test(l));
  return first?.toLowerCase().startsWith("pt") ? "pt" : "en";
}

function PublicTournamentPage() {
  const { i18n } = useTranslation();
  const lang = useMemo(() => browserLanguage(), []);
  const fixed = useMemo(() => {
    const clone = i18n.cloneInstance({ lng: lang });
    return clone;
  }, [i18n, lang]);
  return (
    <I18nextProvider i18n={fixed}>
      <PublicBody />
    </I18nextProvider>
  );
}

function PublicBody() {
  const { shareId } = Route.useParams();
  const { t, i18n } = useTranslation();
  const [data, setData] = useState<PublicTournament | null>(null);
  const [ended, setEnded] = useState(false);
  const [connected, setConnected] = useState(true);
  const [tab, setTab] = useState<TournamentTab>("fixtures");

  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.append(meta);
    document.documentElement.lang = i18n.language;
    return () => meta.remove();
  }, [i18n.language]);

  useEffect(() => {
    if (data) document.title = data.name;
  }, [data]);

  useEffect(() => {
    const source = new EventSource(`/api/t/${encodeURIComponent(shareId)}/stream`);
    source.addEventListener("tournament", (e) => {
      const parsed = PublicTournament.safeParse(JSON.parse((e as MessageEvent).data));
      if (parsed.success) setData(parsed.data);
    });
    source.addEventListener("ended", () => {
      source.close();
      setEnded(true);
    });
    source.onopen = () => setConnected(true);
    source.onerror = () => {
      setConnected(false);
      if (source.readyState === EventSource.CLOSED) {
        void fetch(`/api/t/${encodeURIComponent(shareId)}`).then((r) => {
          if (r.status === 404) setEnded(true);
        });
      }
    };
    return () => source.close();
  }, [shareId]);

  const view = useMemo(() => (data ? publicView(data) : null), [data]);

  if (ended) {
    return (
      <main className="mx-auto max-w-lg p-6">
        <p role="status" className="rounded-2xl border bg-card p-4">
          {t("tournaments.public.ended")}
        </p>
      </main>
    );
  }
  if (!data || !view) {
    return (
      <main className="mx-auto max-w-lg p-6">
        <p role="status" className="text-muted-foreground">
          {t("tournaments.public.loading")}
        </p>
      </main>
    );
  }
  const liveIds = Object.entries(data.matches).filter(
    ([, m]) => m.status === "live" && m.liveShareId,
  );

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-bold font-display text-[28px] leading-tight">{data.name}</h1>
        <p className="text-muted-foreground text-sm">
          {[t(`tournaments.formats.${data.format}`), data.venue, data.startsOn]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {!connected && (
          <p role="status" className="text-sm text-warn-text">
            {t("tournaments.public.reconnecting")}
          </p>
        )}
      </header>
      <Champion view={view} />
      {liveIds.length > 0 && (
        <nav aria-label={t("tournaments.public.liveNow")} className="flex flex-wrap gap-2">
          {liveIds.map(([fixtureId, m]) => {
            const f = view.draw.fixtures.find((x) => x.id === fixtureId);
            if (!f) return null;
            return (
              <a
                key={fixtureId}
                href={`/live/${m.liveShareId}`}
                className="flex min-h-11 items-center gap-2 rounded-full bg-lime px-4 font-semibold text-on-lime text-sm"
              >
                <RadioIcon className="size-4" aria-hidden="true" />
                {view.sideName(f, "A")} – {view.sideName(f, "B")}
              </a>
            );
          })}
        </nav>
      )}
      <Tabs
        tabs={tabsFor(view, t)}
        value={tab}
        onChange={setTab}
        label={t("tournaments.tabs.label")}
      />
      {tab === "fixtures" && <FixtureList view={view} />}
      {tab === "groups" && <GroupTables view={view} />}
      {tab === "bracket" && <Bracket view={view} />}
      {tab === "leaderboard" && <Leaderboard view={view} />}
    </main>
  );
}
