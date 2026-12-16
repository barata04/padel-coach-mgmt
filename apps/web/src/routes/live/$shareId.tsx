// The public scoreboard (S5 §2): anyone with the link follows the match live, without an
// account. In the browser's language (S5 D9), never indexed (D10). EventSource replays what a
// reconnect missed with Last-Event-ID (ADR-007), so the score never skips a point.
import { LiveMessage, LiveSnapshot } from "@padel-coach-mgmt/contracts";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/live/$shareId")({
  component: LivePage,
});

/** No news for this long shows "Last update hh:mm" (S5 §2). */
const STALE_MS = 2 * 60_000;

type Ended = "revoked" | "missing" | null;

/** The first of the browser's languages that the app speaks decides; else English (D9). */
function browserLanguage(langs: readonly string[] = navigator.languages ?? []): "pt" | "en" {
  const first = langs.find((l) => /^(pt|en)\b/i.test(l));
  return first?.toLowerCase().startsWith("pt") ? "pt" : "en";
}

function useNoIndex() {
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.append(meta);
    return () => meta.remove();
  }, []);
}

function LivePage() {
  const { shareId } = Route.useParams();
  const { i18n } = useTranslation();
  const lang = useMemo(() => browserLanguage(), []);
  const t = useMemo(() => i18n.getFixedT(lang), [i18n, lang]);
  const [snapshot, setSnapshot] = useState<LiveSnapshot | null>(null);
  const [ended, setEnded] = useState<Ended>(null);
  const [connected, setConnected] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  useNoIndex();

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = t("broadcast.pageTitle");
  }, [lang, t]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const source = new EventSource(`/api/live/${encodeURIComponent(shareId)}/stream`);
    source.addEventListener("snapshot", (e) => {
      const parsed = LiveSnapshot.safeParse(JSON.parse((e as MessageEvent).data));
      if (parsed.success) setSnapshot(parsed.data);
    });
    source.addEventListener("message", (e) => {
      const parsed = LiveMessage.safeParse(JSON.parse(e.data));
      if (parsed.success) setSnapshot(parsed.data.snapshot);
    });
    source.addEventListener("end", (e) => {
      const reason = (JSON.parse((e as MessageEvent).data) as { reason?: string }).reason;
      source.close();
      if (reason === "revoked") setEnded("revoked");
    });
    source.onopen = () => setConnected(true);
    source.onerror = () => {
      setConnected(false);
      // A refused connection (404: unknown or revoked link) is not retried by EventSource.
      if (source.readyState === EventSource.CLOSED) {
        void fetch(`/api/live/${encodeURIComponent(shareId)}`).then((r) => {
          if (r.status === 404) setEnded((e) => e ?? "missing");
        });
      }
    };
    return () => source.close();
  }, [shareId]);

  if (ended) {
    return (
      <Shell>
        <p role="status" className="m-auto max-w-sm p-6 text-center text-xl">
          {t(ended === "revoked" ? "broadcast.revoked" : "broadcast.missing")}
        </p>
      </Shell>
    );
  }
  if (!snapshot) {
    return (
      <Shell>
        <p className="m-auto p-6 text-night-muted">{t("broadcast.connecting")}</p>
      </Shell>
    );
  }

  const time = (iso: string) =>
    new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  const stale =
    snapshot.status === "live" &&
    snapshot.updatedAt !== null &&
    now - Date.parse(snapshot.updatedAt) > STALE_MS;
  const badge = pressureLabel(snapshot, t);

  return (
    <Shell>
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-4 sm:p-8">
        <header className="flex items-center justify-between gap-3">
          <StatusPill snapshot={snapshot} t={t} time={time} />
          {!connected && snapshot.status !== "finished" && (
            <span className="text-night-muted text-sm">{t("broadcast.reconnecting")}</span>
          )}
        </header>

        <section
          aria-label={t("broadcast.score")}
          className="flex flex-col gap-3"
          aria-live="polite"
        >
          {(["A", "B"] as const).map((team) => (
            <TeamRow key={team} snapshot={snapshot} team={team} />
          ))}
        </section>

        {badge && (
          <p className="self-start rounded-full bg-lime px-4 py-1.5 font-bold text-on-lime uppercase">
            {badge}
          </p>
        )}
        <SetStats snapshot={snapshot} t={t} />
        {stale && snapshot.updatedAt && (
          <p className="text-night-muted">
            {t("broadcast.lastUpdate", { time: time(snapshot.updatedAt) })}
          </p>
        )}
      </div>
      <footer className="p-4 text-center text-night-muted text-xs">Padel Coach Mgmt</footer>
    </Shell>
  );
}

/** Each ended set's pair-level numbers (S6 D9); per-player numbers stay private. */
function SetStats({ snapshot, t }: { snapshot: LiveSnapshot; t: T }) {
  const sets = snapshot.sets.flatMap((s, i) => (s.stats ? [{ i, s, stats: s.stats }] : []));
  if (sets.length === 0) return null;
  return (
    <section aria-labelledby="set-stats" className="flex flex-col gap-2" data-testid="set-stats">
      <h2 id="set-stats" className="font-bold text-night-muted text-sm uppercase tracking-wider">
        {t("broadcast.setStats")}
      </h2>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-night-muted">
            <th scope="col" className="text-left font-normal">
              {t("broadcast.set")}
            </th>
            <th scope="col" className="text-right font-normal">
              {t("broadcast.pointsWon")}
            </th>
            <th scope="col" className="text-right font-normal">
              {t("broadcast.breaks")}
            </th>
          </tr>
        </thead>
        <tbody>
          {sets.map(({ i, s, stats }) => (
            <tr key={i} className="border-night-muted/30 border-t">
              <th scope="row" className="py-1.5 text-left font-normal">
                {t("broadcast.setN", { n: i + 1, a: s.A, b: s.B })}
              </th>
              <td className="text-right tabular-nums">
                {stats.pointsWon.A}–{stats.pointsWon.B}
              </td>
              <td className="text-right tabular-nums">
                {stats.breaks.A}–{stats.breaks.B}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="dark flex min-h-dvh flex-col bg-night text-night-text">{children}</div>;
}

type T = ReturnType<ReturnType<typeof useTranslation>["i18n"]["getFixedT"]>;

function StatusPill({
  snapshot,
  t,
  time,
}: {
  snapshot: LiveSnapshot;
  t: T;
  time: (iso: string) => string;
}) {
  if (snapshot.status === "live") {
    return (
      <span className="flex items-center gap-2 font-bold uppercase tracking-wider">
        <span className="size-3 animate-pulse rounded-full bg-red-500" aria-hidden="true" />
        {t("broadcast.live")}
      </span>
    );
  }
  if (snapshot.status === "finished") {
    return <span className="font-bold uppercase tracking-wider">{t("broadcast.final")}</span>;
  }
  return (
    <span className="font-bold uppercase tracking-wider">
      {snapshot.scheduledAt
        ? t("broadcast.startsAt", { time: time(snapshot.scheduledAt) })
        : t("broadcast.scheduled")}
    </span>
  );
}

function TeamRow({ snapshot, team }: { snapshot: LiveSnapshot; team: "A" | "B" }) {
  const serving = snapshot.serverTeam === team;
  const won = snapshot.winner === team;
  const live = snapshot.status === "live";
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-2xl bg-night-raised p-4 sm:p-6",
        won && "ring-2 ring-lime",
      )}
      data-team={team}
    >
      <span
        className={cn("size-3 shrink-0 rounded-full", serving ? "bg-lime" : "bg-transparent")}
        aria-hidden="true"
      />
      <span
        className="min-w-0 flex-1 truncate font-semibold text-xl sm:text-3xl"
        data-testid={`pair-${team}`}
      >
        {snapshot.pairs[team]}
        {serving && <span className="sr-only"> (serve)</span>}
      </span>
      <span className="flex gap-1.5" aria-hidden="true">
        {snapshot.sets.slice(0, live ? -1 : undefined).map((s, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: sets are positional
            key={i}
            className={cn(
              "grid min-w-8 place-items-center rounded-lg px-1.5 py-1 font-bold tabular-nums",
              s.winner === team ? "bg-night-text text-night" : "bg-night text-night-muted",
            )}
          >
            {s[team]}
          </span>
        ))}
      </span>
      {live && (
        <>
          <span
            className="w-10 text-center font-bold text-2xl tabular-nums sm:text-4xl"
            data-testid={`games-${team}`}
          >
            {snapshot.isMatchTieBreak ? "" : snapshot.games[team]}
          </span>
          <span
            className="w-16 rounded-xl bg-night py-1 text-center font-bold font-display text-3xl text-lime tabular-nums sm:text-5xl"
            data-testid={`points-${team}`}
          >
            {snapshot.points[team]}
          </span>
        </>
      )}
    </div>
  );
}

function pressureLabel(s: LiveSnapshot, t: T): string | null {
  if (s.status !== "live") return null;
  const parts: string[] = [];
  if (s.pressure.decisive)
    parts.push(t(s.pressure.decisive === "star" ? "score.starPoint" : "score.goldenPoint"));
  if (s.pressure.kind) parts.push(t(`score.${s.pressure.kind}Point`));
  return parts.length ? parts.join(" · ") : null;
}
