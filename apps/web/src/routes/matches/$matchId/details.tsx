// Match detail (S3c §3.3): the header with both pairs and the result, a Summary with a one-line
// description built by fixed rules, the point-by-point log, and the match's actions.
import { tagLabel } from "@padel-coach-mgmt/contracts";
import type { Team } from "@padel-coach-mgmt/scoring-engine";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import {
  ArrowLeftIcon,
  DownloadIcon,
  MonitorSmartphoneIcon,
  PencilIcon,
  PlayIcon,
  RadioIcon,
  TagIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Chip, initialsOf, ListCard, PairBar } from "@/components/courtside/bits";
import { DeleteMatchButton } from "@/components/DeleteMatchButton";
import { ShareLiveDialog } from "@/components/live/ShareLiveDialog";

import { CoachStats } from "@/components/stats/CoachStats";
import { MatchStats } from "@/components/stats/MatchStats";
import { TagMode } from "@/components/stats/TagMode";
import { TagPointDialog } from "@/components/stats/TagPointDialog";
import { Button } from "@/components/ui/button";
import { db } from "@/db/db";
import { annotatePoint, exportMatch } from "@/db/repo";
import { presetOf, setText } from "@/domain/format";
import { type Description, describeMatch, type PointLog, pointLog } from "@/domain/insights";
import { coachOf, reportOf } from "@/domain/report";
import { useLeaseWatch } from "@/hooks/useLeaseWatch";
import { type MatchView, useMatch } from "@/hooks/useMatch";
import { useTagFlow, type WriteTag } from "@/hooks/useTagFlow";
import { shortDate, timeOf } from "@/lib/dates";
import { downloadJson } from "@/lib/download";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/matches/$matchId/details")({
  component: MatchDetail,
});

const TABS = ["summary", "stats", "points"] as const;
type Tab = (typeof TABS)[number];

function MatchDetail() {
  const { t } = useTranslation();
  const { matchId } = Route.useParams();
  const view = useMatch(matchId);
  const [tab, setTab] = useState<Tab>("summary");
  // A match scored on another device moves here as it's scored (S5 §2: the owner's stream).
  useLeaseWatch(matchId, view?.status === "live" && !view.scoredHere ? "watching" : "off");
  const log = useMemo(
    () => (view ? pointLog(view.match.format, view.replayed.state.engine.log) : null),
    [view],
  );
  if (view === null) return <p className="p-4">{t("match.notFound")}</p>;
  if (view === undefined || !log) return null;

  return (
    <div className="flex min-h-dvh flex-col">
      <Header view={view} />
      <div className="dark bg-night text-night-text">
        <div
          role="tablist"
          aria-label={t("detail.sections")}
          className="mx-auto grid w-full max-w-3xl grid-cols-3"
        >
          {TABS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={tab === id}
              aria-controls={`panel-${id}`}
              onClick={() => setTab(id)}
              className={cn(
                "h-12 font-bold text-[15px] text-night-muted outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-inset",
                tab === id && "text-night-text shadow-[inset_0_-3px_0_var(--color-lime)]",
              )}
            >
              {t(`detail.tabs.${id}`)}
            </button>
          ))}
        </div>
      </div>
      <div
        role="tabpanel"
        id={`panel-${tab}`}
        aria-labelledby={`tab-${tab}`}
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-3 p-4"
      >
        {tab === "summary" && <Summary view={view} log={log} />}
        {tab === "stats" && (
          <>
            <MatchStats report={reportOf(view.match, view.events)} names={view.names} />
            <CoachStats report={coachOf(view.match, view.events)} names={view.names} />
          </>
        )}
        {tab === "points" && <Points view={view} log={log} />}
        <Actions view={view} />
      </div>
    </div>
  );
}

const pairName = (view: MatchView, team: Team) =>
  `${view.names[`${team}1`]} / ${view.names[`${team}2`]}`;

function Header({ view }: { view: MatchView }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { match, status, replayed, names } = view;
  const { state } = replayed;
  const first = view.events[0]?.createdAt;
  const last = view.events.at(-1)?.createdAt;
  const minutes =
    status === "finished" && first && last
      ? Math.max(1, Math.round((Date.parse(last) - Date.parse(first)) / 60_000))
      : null;
  const when = match.scheduledAt ?? first ?? match.createdAt;
  const preset = presetOf(match.format);
  const meta = [
    shortDate(new Date(when), i18n.language),
    timeOf(when, i18n.language),
    t(`presetsShort.${preset}`),
    match.venue,
    match.court,
  ]
    .filter(Boolean)
    .join(" · ");
  const pill =
    status === "finished"
      ? minutes !== null
        ? t("detail.finalFor", { duration: durationText(t, minutes) })
        : t("detail.final")
      : status === "live"
        ? t("matches.live")
        : t("detail.scheduled");

  return (
    <header className="dark bg-night px-4 pt-3 text-night-text">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3.5">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("nav.back")}
            onClick={() =>
              window.history.length > 1
                ? router.history.back()
                : void router.navigate({ to: "/matches" })
            }
          >
            <ArrowLeftIcon />
          </Button>
          <span className="min-w-0 flex-1 truncate text-center font-semibold text-[13px] text-night-muted">
            {meta}
          </span>
          <span className="size-11" />
        </div>
        <h1 className="sr-only">
          {t("score.title", { a: pairName(view, "A"), b: pairName(view, "B") })}
        </h1>
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
          {(["A", "B"] as const).map((team) => (
            <div
              key={team}
              className={cn(
                "flex flex-col items-center gap-1.5 text-center",
                team === "B" && "order-3",
                state.winner && state.winner !== team && "text-night-muted",
              )}
            >
              <span className="flex" aria-hidden="true">
                {([1, 2] as const).map((n) => (
                  <span
                    key={n}
                    className={cn(
                      "grid size-10 place-items-center rounded-full border-2 border-night font-bold text-[13px]",
                      n === 2 && "-ml-2.5",
                      team === "A" ? "bg-pair-a text-white" : "bg-pair-b text-on-lime",
                      n === 2 && (team === "A" ? "bg-pair-a-deep" : "bg-night-pair-b-text"),
                    )}
                  >
                    {initialsOf(names[`${team}${n}`])}
                  </span>
                ))}
              </span>
              <span className="font-bold text-[15px]">{pairName(view, team)}</span>
            </div>
          ))}
          <div className="order-2 flex flex-col items-center gap-1">
            {status !== "scheduled" && (
              <span className="font-bold font-display text-[44px] leading-none tabular-nums">
                {state.setsWon.A}
                <span className="text-night-muted"> – </span>
                {state.setsWon.B}
              </span>
            )}
            <Chip tone="night" className="h-6 font-extrabold text-[11px] uppercase tracking-wider">
              {pill}
            </Chip>
          </div>
        </div>
        {state.sets.length > 0 && (
          <ul className="flex flex-wrap justify-center gap-1.5 pb-3" aria-label={t("detail.sets")}>
            {state.sets.map((s, i) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: sets are positional
                key={i}
                data-testid="set-score"
                className={cn(
                  "rounded-lg bg-night-raised px-2.5 py-1 font-bold font-display text-sm tabular-nums",
                  s.winner === "B" && "text-night-muted",
                )}
              >
                {setText(s)}
              </li>
            ))}
          </ul>
        )}
        <span className="sr-only" data-testid="final-score">
          {state.sets.map(setText).join("  ")}
        </span>
      </div>
    </header>
  );
}

function durationText(t: ReturnType<typeof useTranslation>["t"], minutes: number) {
  const h = Math.floor(minutes / 60);
  return h > 0
    ? t("detail.hoursMinutes", { h, m: minutes % 60 })
    : t("detail.onlyMinutes", { m: minutes });
}

function describe(t: ReturnType<typeof useTranslation>["t"], d: Description, view: MatchView) {
  switch (d.kind) {
    case "notStarted":
      return t("detail.desc.notStarted");
    case "inProgress":
      return d.leader
        ? t("detail.desc.leads", { pair: pairName(view, d.leader) })
        : t("detail.desc.level");
    case "ended":
      return d.winner
        ? t("detail.desc.endedWinner", {
            pair: pairName(view, d.winner),
            reason: t(`endReason.${d.reason}`).toLocaleLowerCase(),
          })
        : t("detail.desc.endedNoWinner", { reason: t(`endReason.${d.reason}`) });
    default:
      return t(`detail.desc.${d.kind}`, { pair: pairName(view, d.winner) });
  }
}

function Summary({ view, log }: { view: MatchView; log: PointLog }) {
  const { t } = useTranslation();
  const { state } = view.replayed;
  const total = log.points.length;
  const facts = [
    log.breaks.A + log.breaks.B > 0
      ? t("detail.breaks", { a: log.breaks.A, b: log.breaks.B })
      : null,
    log.decisive.played > 0
      ? t(
          view.match.format.deuceMode === "star_point"
            ? "detail.starPoints"
            : "detail.goldenPoints",
          { a: log.decisive.won.A, b: log.decisive.won.B },
        )
      : null,
  ].filter(Boolean);

  return (
    <>
      <div className="flex flex-col gap-2 rounded-2xl border bg-card p-4">
        <p className="font-bold text-[15px]" data-testid="match-description">
          {describe(t, describeMatch(state), view)}
        </p>
        {state.winner && (
          <p className="sr-only">{t("summary.winner", { name: pairName(view, state.winner) })}</p>
        )}
        {facts.length > 0 && (
          <p className="text-muted-foreground text-sm leading-relaxed">{facts.join(" · ")}</p>
        )}
      </div>
      {total > 0 && (
        <div className="flex flex-col gap-2 rounded-2xl border bg-card px-3.5 py-3">
          <h2 className="font-semibold text-[13px] text-muted-foreground">{t("summary.points")}</h2>
          {(["A", "B"] as const).map((team) => (
            <div key={team} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className={cn(
                    "flex items-center gap-2 font-semibold text-sm",
                    team === "A" ? "text-pair-a-text" : "text-pair-b-text",
                  )}
                >
                  <PairBar team={team} className="h-4" />
                  {pairName(view, team)}
                </span>
                <span
                  className="font-bold font-display text-lg tabular-nums"
                  data-testid={`points-won-${team}`}
                >
                  {log.won[team]}
                </span>
              </div>
              <span className="h-1.5 overflow-hidden rounded-full bg-raised" aria-hidden="true">
                <span
                  className={cn(
                    "block h-full rounded-full",
                    team === "A" ? "bg-pair-a" : "bg-pair-b",
                  )}
                  style={{ width: `${(log.won[team] / total) * 100}%` }}
                />
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Tile label={t("detail.pointsPlayed")} value={String(total)} big />
        <Tile label={t("form.format")} value={t(`presetsShort.${presetOf(view.match.format)}`)} />
        {view.match.venue && <Tile label={t("form.venue")} value={view.match.venue} />}
        {view.match.court && <Tile label={t("form.court")} value={view.match.court} />}
        <Tile label={t("form.context")} value={t(`context.${view.match.context}`)} />
      </div>
    </>
  );
}

function Tile({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return (
    <span className="flex flex-col rounded-2xl border bg-card p-3">
      <span className="font-semibold text-muted-foreground text-xs">{label}</span>
      <span
        className={cn(
          "truncate font-bold",
          big ? "font-display text-2xl tabular-nums" : "pt-1 text-base",
        )}
      >
        {value}
      </span>
    </span>
  );
}

function Points({ view, log }: { view: MatchView; log: PointLog }) {
  const { t, i18n } = useTranslation();
  const write: WriteTag = (tag, l3) =>
    void annotatePoint(db, view.match.id, tag.eventId, tag.outcome, tag.player, l3);
  const tagFlow = useTagFlow(write);
  const [tagMode, setTagMode] = useState(false);
  const l3 = view.match.captureLevel === "L3";
  // Each point's latest tag, from the engine's point records (S6 D1).
  const records = new Map(view.replayed.points.map((p) => [p.eventId, p]));
  const canTag = view.scoredHere;
  if (log.points.length === 0) {
    return (
      <p className="rounded-2xl border bg-card p-4 text-muted-foreground">{t("detail.noPoints")}</p>
    );
  }
  const sets = [...new Set(log.points.map((p) => p.setIndex))].reverse();
  if (tagMode) {
    return (
      <TagMode
        points={view.replayed.points}
        names={view.names}
        write={write}
        onExit={() => setTagMode(false)}
      />
    );
  }
  return (
    <>
      {canTag && (
        <Button variant="outline" className="self-start" onClick={() => setTagMode(true)}>
          <TagIcon />
          {t("l3.tagMode")}
        </Button>
      )}
      {sets.map((setIndex) => (
        <section
          key={setIndex}
          className="flex flex-col gap-2"
          aria-labelledby={`h-set-${setIndex}`}
        >
          <h2
            id={`h-set-${setIndex}`}
            className="mx-1 font-bold text-[13px] text-muted-foreground uppercase tracking-wider"
          >
            {t("detail.setN", { n: setIndex + 1 })}
          </h2>
          <ListCard>
            <ol className="flex flex-col divide-y divide-border" reversed>
              {log.points
                .filter((p) => p.setIndex === setIndex)
                .reverse()
                .map((p) => (
                  <li
                    key={p.eventId}
                    data-testid="point-row"
                    className="flex min-h-12 items-center gap-2.5 px-3.5 py-2 text-sm"
                  >
                    <PairBar team={p.winner} className="h-6" />
                    <span
                      className={cn(
                        "min-w-0 flex-1 truncate font-semibold",
                        p.winner === "A" ? "text-pair-a-text" : "text-pair-b-text",
                      )}
                    >
                      {pairName(view, p.winner)}
                    </span>
                    <span className="flex flex-wrap justify-end gap-1">
                      {p.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md bg-raised px-1.5 py-0.5 font-semibold text-[11px] text-muted-foreground"
                        >
                          {t(`detail.tag.${tag}`)}
                        </span>
                      ))}
                    </span>
                    {(() => {
                      const record = records.get(p.eventId);
                      const outcome = record?.detail?.outcome;
                      const by = record?.detail?.byPlayer;
                      return (
                        <>
                          {outcome && (
                            <span className="rounded-md bg-lime/30 px-1.5 py-0.5 font-semibold text-[11px]">
                              {t(`l2.outcome.${outcome}`)}
                              {by ? ` · ${view.names[by]}` : ""}
                              {record?.detail?.shotType
                                ? ` · ${tagLabel(record.detail.shotType, i18n.language)}`
                                : ""}
                              {record?.detail?.zone ? ` · ${record.detail.zone}` : ""}
                            </span>
                          )}
                          {canTag && record && (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={t("l2.tagPoint", { n: record.index + 1 })}
                              onClick={() =>
                                tagFlow.open({
                                  eventId: record.eventId,
                                  winner: record.winner,
                                  server: record.server,
                                  ...(l3 ? { l3: true } : {}),
                                })
                              }
                            >
                              <TagIcon />
                            </Button>
                          )}
                        </>
                      );
                    })()}
                    <span className="w-20 shrink-0 text-right font-bold font-display tabular-nums">
                      {p.games.A}-{p.games.B}
                      {p.points && (
                        <span className="text-muted-foreground">
                          {" "}
                          {p.points.A}-{p.points.B}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
            </ol>
          </ListCard>
        </section>
      ))}
      <TagPointDialog flow={tagFlow} names={view.names} />
    </>
  );
}

function Actions({ view }: { view: MatchView }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { match, status } = view;
  const matchId = match.id;
  const readOnly = !view.scoredHere;
  const [sharing, setSharing] = useState(false);
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      <ShareLiveDialog matchId={matchId} open={sharing} onOpenChange={setSharing} />
      {view.rejected > 0 && (
        <Link to="/matches/$matchId/review" params={{ matchId }} className="w-full">
          <Chip
            tone="danger"
            icon={TriangleAlertIcon}
            className="h-11 w-full justify-center text-sm"
          >
            {t("home.needsReview")}
          </Chip>
        </Link>
      )}
      {view.leaseLost && view.rejected === 0 && (
        <Chip tone="neutral" icon={MonitorSmartphoneIcon} className="h-11">
          {t("home.elsewhere")}
        </Chip>
      )}
      {status === "scheduled" && (
        <>
          <Button asChild size="touch" variant="lime" className="flex-1">
            <Link to="/matches/$matchId/start" params={{ matchId }}>
              <PlayIcon />
              {t("home.start")}
            </Link>
          </Button>
          <Button asChild size="touch" variant="outline">
            <Link to="/matches/$matchId/edit" params={{ matchId }}>
              <PencilIcon />
              {t("home.edit")}
            </Link>
          </Button>
        </>
      )}
      {status === "live" && (
        <Button asChild size="touch" variant={readOnly ? "outline" : "lime"} className="flex-1">
          <Link to="/matches/$matchId" params={{ matchId }}>
            {t(readOnly ? "home.view" : "home.continue")}
          </Link>
        </Button>
      )}
      {status !== "finished" && (
        <Button size="touch" variant="outline" onClick={() => setSharing(true)}>
          <RadioIcon />
          {t("share.title")}
        </Button>
      )}
      <Button
        size="touch"
        variant="outline"
        onClick={() =>
          void exportMatch(db, matchId).then((f) =>
            downloadJson(`padel-match-${matchId.slice(0, 8)}.json`, f),
          )
        }
      >
        <DownloadIcon />
        {t("detail.export")}
      </Button>
      {status !== "live" && (
        <DeleteMatchButton matchId={matchId} onDeleted={() => void navigate({ to: "/matches" })} />
      )}
    </div>
  );
}
