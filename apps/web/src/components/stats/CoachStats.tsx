// The Stats tab's coach sections (S9a): each player's point-ending shots (L3), a heatmap of the
// zones they were hit from on the hitter's half (custom SVG, ADR-015, with a data table as the
// alternative, S9 §3), and serve and return points (S9 D7).
import type { CoachReport } from "@padel-coach-mgmt/analytics";
import { tagLabel, ZONES } from "@padel-coach-mgmt/contracts";
import type { PlayerRef } from "@padel-coach-mgmt/scoring-engine";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Tabs } from "@/components/tournaments/Tabs";
import { PLAYER_REFS, teamOf } from "@/domain/match";
import { percent } from "@/domain/report";
import { Table } from "./MatchStats";

const GRID = [
  ["N-R", "N-D"],
  ["T-R", "T-D"],
  ["B-R", "B-D"],
] as const;

function Heatmap({
  player,
  name,
  zones,
  mode,
}: {
  player: PlayerRef;
  name: string;
  zones: CoachReport["players"][PlayerRef]["zones"];
  mode: "won" | "lost";
}) {
  const { t } = useTranslation();
  const counts = GRID.flat().map((z) => zones[z]?.[mode] ?? 0);
  const max = Math.max(1, ...counts);
  const colour = teamOf(player) === "A" ? "var(--color-pair-a)" : "var(--color-pair-b)";
  const label = t("coach.heatmapLabel", {
    name,
    mode: t(`coach.${mode}`),
    counts: GRID.flat()
      .map((z) => `${z} ${zones[z]?.[mode] ?? 0}`)
      .join(", "),
  });
  return (
    <figure className="flex flex-col items-center gap-1" data-testid={`heatmap-${player}`}>
      <svg viewBox="0 0 120 150" className="w-full max-w-40" role="img" aria-label={label}>
        <rect x="1" y="1" width="118" height="148" rx="4" className="fill-card stroke-border" />
        {GRID.map((row, r) =>
          row.map((zone, c) => {
            const n = zones[zone]?.[mode] ?? 0;
            return (
              <g key={zone}>
                <rect
                  x={4 + c * 57}
                  y={4 + r * 48}
                  width="55"
                  height="46"
                  rx="3"
                  fill={colour}
                  fillOpacity={n ? 0.15 + 0.7 * (n / max) : 0.04}
                />
                <text
                  x={4 + c * 57 + 27.5}
                  y={4 + r * 48 + 28}
                  textAnchor="middle"
                  className="fill-foreground font-bold text-[14px]"
                  style={{ paintOrder: "stroke", stroke: "var(--color-card)", strokeWidth: 3 }}
                >
                  {n}
                </text>
              </g>
            );
          }),
        )}
        {/* The net at the top. */}
        <line x1="1" y1="1.5" x2="119" y2="1.5" className="stroke-foreground" strokeWidth="3" />
      </svg>
      <figcaption className="font-semibold text-sm">{name}</figcaption>
    </figure>
  );
}

export function CoachStats({
  report,
  names,
}: {
  report: CoachReport;
  names: Record<PlayerRef, string>;
}) {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<"won" | "lost">("won");
  const lang = i18n.language;
  const shotRows = PLAYER_REFS.flatMap((p) =>
    Object.entries(report.players[p].shots)
      .sort(([, a], [, b]) => b.winners + b.errors - (a.winners + a.errors))
      .map(
        ([code, s]) =>
          [`${names[p]} · ${tagLabel(code, lang)}`, String(s.winners), String(s.errors)] as const,
      ),
  );
  const zoneRows = PLAYER_REFS.map(
    (p) =>
      [
        names[p],
        ...ZONES.map((z) => String(report.players[p].zones[z.code]?.[mode] ?? 0)),
      ] as const,
  );
  const known = report.receiverKnown > 0;
  return (
    <div className="flex flex-col gap-4" data-testid="coach-stats">
      <section aria-labelledby="h-shots" className="flex flex-col gap-2">
        <h2 id="h-shots" className="mx-1 font-bold text-lg">
          {t("coach.shots")}
        </h2>
        {report.tagged === 0 ? (
          <p className="rounded-2xl border bg-card p-4 text-muted-foreground">
            {t("coach.noShots")}
          </p>
        ) : (
          <Table
            caption={t("coach.shotsCaption", { count: report.tagged })}
            head={[t("coach.playerShot"), t("coach.winners"), t("coach.errors")]}
            rows={shotRows}
          />
        )}
      </section>

      <section aria-labelledby="h-court" className="flex flex-col gap-2">
        <h2 id="h-court" className="mx-1 font-bold text-lg">
          {t("coach.court")}
        </h2>
        <Tabs
          tabs={[
            { id: "won", label: t("coach.won") },
            { id: "lost", label: t("coach.lost") },
          ]}
          value={mode}
          onChange={setMode}
          label={t("coach.court")}
        />
        <div className="grid grid-cols-2 gap-3 rounded-2xl border bg-card p-3 sm:grid-cols-4">
          {PLAYER_REFS.map((p) => (
            <Heatmap
              key={p}
              player={p}
              name={names[p]}
              zones={report.players[p].zones}
              mode={mode}
            />
          ))}
        </div>
        <Table
          caption={t("coach.zonesCaption", { mode: t(`coach.${mode}`) })}
          head={[t("coach.player"), ...ZONES.map((z) => z.code)]}
          rows={zoneRows}
        />
      </section>

      <section aria-labelledby="h-serve" className="flex flex-col gap-2">
        <h2 id="h-serve" className="mx-1 font-bold text-lg">
          {t("coach.serveReturn")}
        </h2>
        <Table
          caption={t("coach.serveCaption")}
          head={[
            t("coach.player"),
            t("coach.servePoints"),
            t("coach.aces"),
            t("coach.doubleFaults"),
            t("coach.returnPoints"),
          ]}
          rows={PLAYER_REFS.map((p) => {
            const c = report.players[p];
            return [
              names[p],
              `${c.serve.won}/${c.serve.points} (${percent(c.serve.won, c.serve.points)})`,
              String(c.serve.aces),
              String(c.serve.doubleFaults),
              known
                ? `${c.return.won}/${c.return.points} (${percent(c.return.won, c.return.points)})`
                : t("coach.notEnough"),
            ] as const;
          })}
        />
        {!known && <p className="text-muted-foreground text-sm">{t("coach.noPositions")}</p>}
      </section>
    </div>
  );
}
