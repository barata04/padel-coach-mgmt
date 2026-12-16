// Monthly trends (S9 D8): months with 3 matches or more, as a Recharts line chart with the data
// table as the alternative.
import type { TrendPoint } from "@padel-coach-mgmt/analytics";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { Table } from "@/components/stats/MatchStats";
import { type ChartConfig, ChartContainer } from "@/components/ui/chart";
import { pct } from "./Record";

const SERIES = ["pointsWon", "serveWon", "returnWon"] as const;

export function Trends({ trends }: { trends: readonly TrendPoint[] }) {
  const { t } = useTranslation();
  const id = useId();
  const config: ChartConfig = {
    pointsWon: { label: t("career.pointsWon"), color: "var(--color-pair-a)" },
    serveWon: { label: t("career.serveWon"), color: "var(--color-pair-b)" },
    returnWon: { label: t("career.returnWon"), color: "var(--color-muted-foreground)" },
  };
  const data = trends.map((p) => ({
    month: p.month,
    ...Object.fromEntries(
      SERIES.map((k) => [k, p[k] === null ? null : Math.round((p[k] as number) * 100)]),
    ),
  }));
  return (
    <section aria-labelledby={id} className="rounded-2xl border bg-card p-3.5" data-testid="trends">
      <h2 id={id} className="font-bold">
        {t("career.trends")}
      </h2>
      {trends.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t("career.noTrends")}</p>
      ) : (
        <>
          <ul className="mt-1 flex flex-wrap gap-3 text-xs">
            {SERIES.map((k) => (
              <li key={k} className="flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="size-2.5 rounded-full"
                  style={{ background: config[k]?.color }}
                />
                {config[k]?.label}
              </li>
            ))}
          </ul>
          <ChartContainer config={config} className="mt-2 h-48" aria-hidden="true">
            <LineChart
              accessibilityLayer={false}
              data={data}
              margin={{ left: 0, right: 8, top: 8 }}
            >
              <CartesianGrid vertical={false} />
              <XAxis dataKey="month" tickLine={false} axisLine={false} />
              <YAxis width={32} tickLine={false} axisLine={false} domain={[0, 100]} unit="%" />
              {SERIES.map((k) => (
                <Line
                  key={k}
                  dataKey={k}
                  stroke={`var(--color-${k})`}
                  strokeWidth={2}
                  dot
                  connectNulls
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ChartContainer>
          <div className="mt-2">
            <Table
              caption={t("career.trendsTable")}
              head={[
                t("career.month"),
                t("career.matches"),
                t("career.pointsWon"),
                t("career.serveWon"),
                t("career.returnWon"),
                t("career.winnersPerMatch"),
                t("career.errorsPerMatch"),
              ]}
              rows={trends.map((p) => [
                p.month,
                String(p.matches),
                pct(p.pointsWon),
                pct(p.serveWon),
                pct(p.returnWon),
                p.winnersPerMatch === null ? "–" : p.winnersPerMatch.toFixed(1),
                p.errorsPerMatch === null ? "–" : p.errorsPerMatch.toFixed(1),
              ])}
            />
          </div>
        </>
      )}
    </section>
  );
}
