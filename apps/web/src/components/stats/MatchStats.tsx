// The match detail's Stats tab (S6 §2, S3c D9): per-set and whole-match tables, the momentum
// chart with its data table, and the L2 player table. Computed from the device's own log.
import type { MatchReport, Shots, Summary } from "@padel-coach-mgmt/analytics";
import type { PlayerRef } from "@padel-coach-mgmt/scoring-engine";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Area, AreaChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from "recharts";
import { l1Rows } from "@/components/scoring/SetSummaryCard";
import { type ChartConfig, ChartContainer } from "@/components/ui/chart";
import { PLAYER_REFS } from "@/domain/match";
import { cn } from "@/lib/utils";

const SHOT_KEYS: readonly (keyof Shots)[] = [
  "winners",
  "forcedErrors",
  "unforcedErrors",
  "aces",
  "doubleFaults",
];

export function Table({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: readonly string[];
  rows: readonly (readonly string[])[];
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card">
      <table className="w-full text-sm">
        <caption className="px-3.5 pt-3 text-left font-bold">{caption}</caption>
        <thead>
          <tr className="text-muted-foreground">
            {head.map((h, i) => (
              <th
                key={h || i}
                scope="col"
                className={cn("px-3.5 py-2 font-semibold", i === 0 ? "text-left" : "text-right")}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r[0]} className="border-border border-t">
              {r.map((cell, i) =>
                i === 0 ? (
                  <th key="label" scope="row" className="px-3.5 py-2 text-left font-normal">
                    {cell}
                  </th>
                ) : (
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional
                  <td key={i} className="px-3.5 py-2 text-right tabular-nums">
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MatchStats({
  report,
  names,
}: {
  report: MatchReport;
  names: Record<PlayerRef, string>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const scopes = useMemo(() => [report.match, ...report.sets], [report]);
  const [scope, setScope] = useState(0);
  const s: Summary = scopes[scope] ?? report.match;
  const pair = (team: "A" | "B") => `${names[`${team}1`]} / ${names[`${team}2`]}`;
  const label = (x: Summary) =>
    x.scope === "match" ? t("stats.match") : t("detail.setN", { n: (x.setIndex ?? 0) + 1 });

  if (report.match.points === 0) {
    return (
      <p className="rounded-2xl border bg-card p-4 text-muted-foreground">{t("detail.noPoints")}</p>
    );
  }

  const config: ChartConfig = {
    diff: { label: t("stats.momentum"), color: "var(--color-lime)" },
  };
  const data = report.momentum.map((m) => ({ point: m.index + 1, diff: m.diff }));
  const setEnds = report.momentum.filter((m) => m.setEnd).map((m) => m.index + 1);

  return (
    <div className="flex flex-col gap-3" data-testid="match-stats">
      <fieldset className="flex flex-wrap gap-2">
        <legend className="sr-only">{t("stats.scope")}</legend>
        {scopes.map((x, i) => (
          <button
            key={x.scope + String(x.setIndex)}
            type="button"
            aria-pressed={scope === i}
            onClick={() => setScope(i)}
            className={cn(
              "h-11 rounded-full border px-4 font-semibold text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring",
              scope === i && "border-transparent bg-lime text-on-lime",
            )}
          >
            {label(x)}
          </button>
        ))}
      </fieldset>

      <Table
        caption={`${label(s)} · ${s.score.A}–${s.score.B}`}
        head={["", pair("A"), pair("B")]}
        rows={l1Rows(s, t).map((r) => [r.label, r.A, r.B])}
      />
      <p className="mx-1 text-muted-foreground text-sm">
        {t("stats.facts", { points: s.points, deuce: s.deuceGames })}
        {s.durationMinutes !== null && ` · ${t("stats.minutes", { m: s.durationMinutes })}`}
      </p>

      {s.annotated > 0 && (
        <>
          <Table
            caption={t("stats.shotsByPlayer")}
            head={["", ...SHOT_KEYS.map((k) => t(`stats.shots.${k}`))]}
            rows={PLAYER_REFS.map((p) => [
              names[p],
              ...SHOT_KEYS.map((k) => String(s.players[p][k])),
            ])}
          />
          {s.annotated < s.points && (
            <p className="mx-1 text-muted-foreground text-sm">
              {t("stats.partlyTagged", { n: s.annotated, m: s.points })}
            </p>
          )}
        </>
      )}

      <section aria-labelledby={id} className="rounded-2xl border bg-card p-3.5">
        <h2 id={id} className="font-bold">
          {t("stats.momentum")}
        </h2>
        <p className="text-muted-foreground text-sm">
          {t("stats.momentumHint", { a: pair("A"), b: pair("B") })}
        </p>
        <ChartContainer config={config} className="mt-2 h-48" aria-hidden="true">
          <AreaChart
            accessibilityLayer={false}
            data={data}
            margin={{ left: 0, right: 8, top: 8, bottom: 0 }}
          >
            <CartesianGrid vertical={false} />
            <XAxis dataKey="point" tickLine={false} axisLine={false} minTickGap={24} />
            <YAxis width={28} tickLine={false} axisLine={false} allowDecimals={false} />
            <ReferenceLine y={0} stroke="var(--color-border)" />
            {setEnds.map((x) => (
              <ReferenceLine
                key={x}
                x={x}
                strokeDasharray="4 4"
                stroke="var(--color-muted-foreground)"
              />
            ))}
            <Area
              dataKey="diff"
              type="stepAfter"
              stroke="var(--color-diff)"
              fill="var(--color-diff)"
              fillOpacity={0.25}
              isAnimationActive={false}
            />
          </AreaChart>
        </ChartContainer>
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer">{t("stats.momentumTable")}</summary>
          <table className="mt-2 w-full">
            <thead>
              <tr>
                <th scope="col" className="text-left">
                  {t("stats.point")}
                </th>
                <th scope="col" className="text-right">
                  {t("stats.difference")}
                </th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.point}>
                  <td>{d.point}</td>
                  <td className="text-right tabular-nums">{d.diff > 0 ? `+${d.diff}` : d.diff}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </section>
    </div>
  );
}
