// Micro-benchmark (spec §7): replay of a 5-set match of ~400 points should take < 5 ms
// on a mid-range tablet. Not a CI gate: run with `pnpm --filter @padel-coach-mgmt/scoring-engine bench`
// (Vitest 5 runs `*.bench.ts` files only under `vitest bench`).
import { test } from "vitest";
import { FIP_PRO_2026, type MatchEvent, type MatchFormat, replay } from "../src/index.ts";

const format: MatchFormat = { ...FIP_PRO_2026, bestOf: 5, deuceMode: "advantage" };

/** Every game goes to deuce six times before it is won; sets alternate 6-0, so all 5 are played. */
function longMatch(): MatchEvent[] {
  const events: MatchEvent[] = [
    {
      type: "MatchStarted",
      id: "s",
      firstServer: "A1",
      serveOrder: ["A1", "B1", "A2", "B2"],
      startSide: { A: "left" },
    },
  ];
  let n = 0;
  const point = (winner: "A" | "B") => events.push({ type: "PointPlayed", id: `p${n++}`, winner });
  for (const setWinner of ["A", "B", "A", "B", "A"] as const) {
    for (let g = 0; g < 6; g++) {
      for (const w of "ABABABABABAB") point(w as "A" | "B");
      point(setWinner);
      point(setWinner);
    }
  }
  return events;
}

const events = longMatch();

test(`replay of a 5-set match (${events.length - 1} points)`, async ({ bench }) => {
  const result = await bench("replay", () => {
    const r = replay(format, events);
    if (!r.ok) throw new Error(r.error.code);
  }).run();
  const ms = (n: number) => `${n.toFixed(2)} ms`;
  console.log(
    `replay ${events.length - 1} points: mean ${ms(result.latency.mean)}, p99 ${ms(result.latency.p99)}`,
  );
});
