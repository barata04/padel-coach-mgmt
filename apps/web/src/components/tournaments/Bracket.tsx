// The knockout bracket (S8a) as SVG (CLAUDE.md: custom SVG for diagrams), one column per round.
// The drawing is hidden from screen readers; the same fixtures are listed as text beside it.
import type { Fixture } from "@padel-coach-mgmt/tournaments";
import { useTranslation } from "react-i18next";
import type { TournamentView } from "@/domain/tournament";
import { useRoundTitle } from "./FixtureList";

const BOX_W = 220;
const BOX_H = 60;
const GAP_X = 48;
const GAP_Y = 16;
const HEAD = 28;

function truncate(s: string, max = 26) {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export function Bracket({ view }: { view: TournamentView }) {
  const { t } = useTranslation();
  const title = useRoundTitle(view);
  const ko = view.draw.fixtures.filter((f) => f.stage === "knockout");
  if (ko.length === 0) return null;
  const rounds = Math.max(...ko.map((f) => f.round));
  const byRound = Array.from({ length: rounds }, (_, r) =>
    ko.filter((f) => f.round === r + 1).sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0)),
  );
  // Round 1 may have fewer fixtures (byes): lay out by the full slot count of round 2's feeders.
  const firstSlots = Math.max(byRound[0]?.length ?? 0, (byRound[1]?.length ?? 0) * 2);
  const height = HEAD + firstSlots * (BOX_H + GAP_Y);
  const width = rounds * (BOX_W + GAP_X);
  const centre = new Map<string, number>();
  const yOf = (f: Fixture, r: number) => {
    const count = r === 0 ? firstSlots : (byRound[r]?.length ?? 1);
    const band = (height - HEAD) / count;
    return HEAD + band * (f.slot ?? 0) + band / 2;
  };

  const boxes = byRound.flatMap((fixtures, r) =>
    fixtures.map((f) => {
      const cy = yOf(f, r);
      centre.set(f.id, cy);
      const x = r * (BOX_W + GAP_X);
      const outcome = view.tour.outcome(f);
      const score = view.score(f);
      const line = (side: "A" | "B", dy: number) => {
        const name = view.entryName(view.tour.side(f, side)) ?? t("tournaments.tbd");
        return (
          <text
            x={x + 10}
            y={cy + dy}
            className={outcome?.winner === side ? "fill-foreground font-bold" : "fill-foreground"}
            fontSize="13"
          >
            {truncate(name)}
          </text>
        );
      };
      return (
        <g key={f.id}>
          <rect
            x={x}
            y={cy - BOX_H / 2}
            width={BOX_W}
            height={BOX_H}
            rx="10"
            className={score?.live ? "fill-card stroke-lime" : "fill-card stroke-border"}
            strokeWidth={score?.live ? 3 : 1}
          />
          {line("A", -8)}
          {line("B", 14)}
          {score?.text && (
            <text
              x={x + BOX_W - 8}
              y={cy + BOX_H / 2 - 4}
              textAnchor="end"
              fontSize="10"
              className="fill-muted-foreground"
            >
              {score.text}
            </text>
          )}
        </g>
      );
    }),
  );
  const links = byRound.flatMap((fixtures, r) =>
    fixtures.flatMap((f) =>
      [f.a, f.b].flatMap((s) => {
        if (s.kind !== "winner") return [];
        const from = centre.get(s.fixtureId);
        const to = centre.get(f.id);
        if (from === undefined || to === undefined) return [];
        const x1 = (r - 1) * (BOX_W + GAP_X) + BOX_W;
        const x2 = r * (BOX_W + GAP_X);
        const mid = x1 + GAP_X / 2;
        return [
          <path
            key={`${s.fixtureId}-${f.id}`}
            d={`M${x1} ${from}H${mid}V${to}H${x2}`}
            fill="none"
            className="stroke-border"
            strokeWidth="1.5"
          />,
        ];
      }),
    ),
  );
  const champion = view.tour.champion();

  return (
    <figure className="flex flex-col gap-3">
      <section
        aria-label={t("tournaments.tabs.bracket")}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be focusable
        tabIndex={0}
        className="overflow-x-auto rounded-2xl border bg-background p-3 outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
        data-testid="bracket"
      >
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          aria-hidden="true"
          className="max-w-none"
        >
          {byRound.map((fixtures, r) =>
            fixtures[0] ? (
              <text
                key={fixtures[0].id}
                x={r * (BOX_W + GAP_X)}
                y={16}
                fontSize="12"
                className="fill-muted-foreground font-semibold"
              >
                {title(fixtures[0])}
              </text>
            ) : null,
          )}
          {links}
          {boxes}
        </svg>
      </section>
      <figcaption className="sr-only">
        <ol>
          {ko.map((f) => (
            <li key={f.id}>
              {title(f)}: {view.entryName(view.tour.side(f, "A")) ?? t("tournaments.tbd")} –{" "}
              {view.entryName(view.tour.side(f, "B")) ?? t("tournaments.tbd")}{" "}
              {view.score(f)?.text ?? ""}
            </li>
          ))}
        </ol>
        {champion && t("tournaments.champion", { name: view.entryName(champion) })}
      </figcaption>
    </figure>
  );
}
