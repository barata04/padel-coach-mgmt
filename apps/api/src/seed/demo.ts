// Demo data for the on-demand AWS stack (S7 §2, D5): invented players and matches, played
// through the scoring engine so every screen shows real numbers. Never production data, never
// real people. Ids are derived from labels, so seeding twice writes nothing new.
import { createHash } from "node:crypto";
import type { IncomingEvent, MatchInput, PlayerInput } from "@padel-coach-mgmt/db";
import {
  apply,
  CLUB_STANDARD,
  initialState,
  type MatchEvent,
  type MatchFormat,
  MINI_SETS,
  type Team,
} from "@padel-coach-mgmt/scoring-engine";

/** A UUID-shaped id from a label: stable across runs. */
export function demoId(label: string): string {
  const h = createHash("sha256").update(`padel-demo:${label}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Invented names; any likeness to a real person is accidental. */
const NAMES = [
  "Alda Corvo",
  "Bento Lagoa",
  "Clara Seixo",
  "Duarte Vime",
  "Elsa Murta",
  "Fábio Calhau",
  "Gil Tojal",
  "Hélia Brejo",
] as const;

/** A small seeded PRNG (mulberry32), so the demo is the same on every run. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface DemoMatch {
  readonly match: MatchInput;
  readonly events: readonly IncomingEvent[];
}

export interface Demo {
  readonly players: readonly PlayerInput[];
  readonly matches: readonly DemoMatch[];
}

interface Plan {
  readonly label: string;
  readonly format: MatchFormat;
  readonly lineup: readonly [number, number, number, number];
  /** Chance that pair A wins a point. */
  readonly edge: number;
  readonly daysAgo: number;
  readonly venue: string;
  readonly context: "friendly" | "league" | "tournament";
  /** Not played yet: no events. */
  readonly scheduled?: boolean;
}

const PLANS: readonly Plan[] = [
  {
    label: "m1",
    format: CLUB_STANDARD,
    lineup: [0, 1, 2, 3],
    edge: 0.56,
    daysAgo: 9,
    venue: "Clube Vale Verde",
    context: "league",
  },
  {
    label: "m2",
    format: CLUB_STANDARD,
    lineup: [4, 5, 6, 7],
    edge: 0.47,
    daysAgo: 6,
    venue: "Clube Vale Verde",
    context: "friendly",
  },
  {
    label: "m3",
    format: MINI_SETS,
    lineup: [0, 2, 4, 6],
    edge: 0.52,
    daysAgo: 4,
    venue: "Pavilhão Norte",
    context: "tournament",
  },
  {
    label: "m4",
    format: CLUB_STANDARD,
    lineup: [1, 3, 5, 7],
    edge: 0.6,
    daysAgo: 2,
    venue: "Pavilhão Norte",
    context: "league",
  },
  {
    label: "m5",
    format: CLUB_STANDARD,
    lineup: [0, 1, 6, 7],
    edge: 0.5,
    daysAgo: -1,
    venue: "Clube Vale Verde",
    context: "friendly",
    scheduled: true,
  },
];

const POINT_SECONDS = 45;

/** Plays a match to the end, point by point, through the engine. */
function play(plan: Plan): MatchEvent[] {
  const next = random(plan.label.charCodeAt(1) * 7919);
  const events: MatchEvent[] = [
    {
      type: "MatchStarted",
      id: demoId(`${plan.label}:start`),
      firstServer: "A1",
      serveOrder: ["A1", "B1", "A2", "B2"],
      startSide: { A: "left" },
    },
  ];
  let state = initialState(plan.format);
  for (const [i, e] of events.entries()) {
    const r = apply(state, e);
    if (!r.ok) throw new Error(`demo ${plan.label} event ${i}: ${r.error.code}`);
    state = r.state;
  }
  for (let n = 0; state.status !== "finished"; n++) {
    if (n > 2000) throw new Error(`demo ${plan.label} never finished`);
    const winner: Team = next() < plan.edge ? "A" : "B";
    const e: MatchEvent = { type: "PointPlayed", id: demoId(`${plan.label}:p${n}`), winner };
    const r = apply(state, e);
    if (!r.ok) throw new Error(`demo ${plan.label} point ${n}: ${r.error.code}`);
    state = r.state;
    events.push(e);
  }
  return events;
}

export function demoData(now: Date): Demo {
  const day = 24 * 60 * 60 * 1000;
  const created = new Date(now.getTime() - 14 * day).toISOString();
  const players: PlayerInput[] = NAMES.map((displayName, i) => ({
    id: demoId(`player:${i}`),
    displayName,
    isGuest: false,
    createdAt: created,
    updatedAt: created,
  }));
  const matches = PLANS.map((plan): DemoMatch => {
    const start = new Date(now.getTime() - plan.daysAgo * day);
    start.setUTCHours(18, 30, 0, 0);
    const ids = plan.lineup.map((i) => players[i]?.id ?? "") as unknown as readonly [
      string,
      string,
      string,
      string,
    ];
    const match: MatchInput = {
      id: demoId(`match:${plan.label}`),
      format: plan.format,
      players: ids,
      context: plan.context,
      venue: plan.venue,
      court: "Campo 2",
      scheduledAt: start.toISOString(),
      createdAt: created,
      updatedAt: created,
    };
    const events = plan.scheduled ? [] : play(plan);
    return {
      match,
      events: events.map((event, i) => ({
        eventId: event.id,
        clientSeq: i + 1,
        type: event.type,
        payload: event,
        clientCreatedAt: new Date(start.getTime() + i * POINT_SECONDS * 1000).toISOString(),
      })),
    };
  });
  return { players, matches };
}
