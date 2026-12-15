// Micro-benchmark (spec §7): replay of a 5-set match of ~400 points should take < 5 ms
// on a mid-range tablet. Not a CI gate: run with `pnpm --filter @padel-coach-mgmt/scoring-engine bench`.
import { test } from "vitest";
import { FIP_PRO_2026, type MatchEvent, type MatchFormat, replay } from "../src/index.ts";

const format: MatchFormat = { ...FIP_PRO_2026, bestOf: 5, deuceMode: "advantage" };

/** Every game goes to deuce four times before it is won 4-0 in games, sets alternate: 5 sets. */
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
      for (const w of "ABABAB") point(w as "A" | "B");
      point(setWinner);
      point(setWinner);
    }
  }
  return events;
}

const events = longMatch();

test(`replay of a 5-set match (${events.length - 1} points)`, async ({ bench }) => {
  await bench("replay", () => {
    const r = replay(format, events);
    if (!r.ok) throw new Error(r.error.code);
  }).run();
});
