// S7 §2: the live load test, against the on-demand stack only. 20 simulated scorers each sync
// points to their own shared match while 1,000 viewers watch the public streams (S5).
// Reports the p95 tap-to-viewer time and any gaps in the event ids viewers saw.
//
// Needs k6 with the xk6-sse extension (Apache-2.0), built by the workflow:
//   xk6 build --with github.com/phymbert/xk6-sse
// Environment: BASE_URL, SESSION_COOKIE (from the seed's load test session), and optionally
// SCORERS (20), VIEWERS (1000), DURATION ("2m"), POINT_EVERY_S (3).
import { check, sleep } from "k6";
import http from "k6/http";
import { Counter, Trend } from "k6/metrics";
import sse from "k6/x/sse";

const BASE = __ENV.BASE_URL;
const COOKIE = __ENV.SESSION_COOKIE;
const SCORERS = Number(__ENV.SCORERS || 20);
const VIEWERS = Number(__ENV.VIEWERS || 1000);
const DURATION = __ENV.DURATION || "2m";
const POINT_EVERY_S = Number(__ENV.POINT_EVERY_S || 3);

/** Server receipt to viewer, per message. */
const delivery = new Trend("live_delivery_ms", true);
/** Tap (the scorer's request) to server acknowledgement. */
const sync = new Trend("sync_ack_ms", true);
const gaps = new Counter("live_gaps");
const reconnects = new Counter("live_reconnects");

export const options = {
  setupTimeout: "3m",
  scenarios: {
    scorers: { executor: "constant-vus", exec: "scorer", vus: SCORERS, duration: DURATION },
    viewers: {
      executor: "ramping-vus",
      exec: "viewer",
      startVUs: 0,
      stages: [
        { duration: "30s", target: VIEWERS },
        { duration: DURATION, target: VIEWERS },
      ],
      gracefulRampDown: "5s",
    },
  },
  thresholds: {
    // S5's goal: a point reaches viewers within 2 s, split between its two halves.
    sync_ack_ms: ["p(95)<500"],
    live_delivery_ms: ["p(95)<1500"],
    live_gaps: ["count==0"],
    checks: ["rate>0.99"],
  },
};

const json = (body) => JSON.stringify(body);
const owner = (device) => ({
  headers: { cookie: COOKIE, "content-type": "application/json", "x-device-id": device },
});
const T0 = new Date().toISOString();

/** Creates four players and one shared, started match per scorer. */
export function setup() {
  if (!BASE || !COOKIE) throw new Error("BASE_URL and SESSION_COOKIE are required");
  const players = [1, 2, 3, 4].map((n) => `loadtest-player-${n}`);
  for (const id of players) {
    const r = http.put(
      `${BASE}/api/players/${id}`,
      json({ displayName: `Load ${id.slice(-1)}`, isGuest: true, createdAt: T0, updatedAt: T0 }),
      owner("loadtest-setup"),
    );
    check(r, { "player saved": (x) => x.status === 200 });
  }
  const matches = [];
  for (let i = 0; i < SCORERS; i++) {
    const id = `loadtest-${Date.now()}-${i}`;
    const device = `loadtest-device-${i}`;
    const format = {
      bestOf: 5,
      gamesPerSet: 6,
      tieBreakAt: 6,
      tieBreakPoints: 7,
      deuceMode: "advantage",
      finalSet: { kind: "standard" },
    };
    const body = {
      format,
      pairA: players.slice(0, 2),
      pairB: players.slice(2),
      context: "friendly",
      createdAt: T0,
      updatedAt: T0,
    };
    check(http.put(`${BASE}/api/matches/${id}`, json(body), owner(device)), {
      "match created": (x) => x.status === 200,
    });
    const share = http.put(
      `${BASE}/api/matches/${id}/share`,
      json({ enabled: true }),
      owner(device),
    );
    const start = http.post(
      `${BASE}/api/matches/${id}/events`,
      json({
        leaseEpoch: 1,
        events: [
          {
            clientSeq: 1,
            createdAt: new Date().toISOString(),
            event: {
              type: "MatchStarted",
              id: `${id}-start`,
              firstServer: "A1",
              serveOrder: ["A1", "B1", "A2", "B2"],
              startSide: { A: "left" },
            },
          },
        ],
      }),
      owner(device),
    );
    check(start, { "match started": (x) => x.status === 200 });
    matches.push({ id, device, shareId: share.json("shareId") });
  }
  return { matches };
}

let clientSeq = 1;

/** One point per POINT_EVERY_S seconds on this scorer's own match. */
export function scorer(data) {
  const m = data.matches[(__VU - 1) % data.matches.length];
  clientSeq += 1;
  const winner = Math.random() < 0.5 ? "A" : "B";
  const event = { type: "PointPlayed", id: `${m.id}-${clientSeq}`, winner };
  const r = http.post(
    `${BASE}/api/matches/${m.id}/events`,
    json({ leaseEpoch: 1, events: [{ clientSeq, createdAt: new Date().toISOString(), event }] }),
    owner(m.device),
  );
  check(r, {
    "point accepted": (x) => x.status === 200 && x.json("results.0.status") === "accepted",
  });
  sync.add(r.timings.duration);
  sleep(POINT_EVERY_S);
}

const lastId = {};

/** Watches one match's public stream; on a drop, reconnects with Last-Event-ID (S5). */
export function viewer(data) {
  const m = data.matches[__VU % data.matches.length];
  const after = lastId[m.shareId];
  if (after !== undefined) reconnects.add(1);
  const headers = after !== undefined ? { "Last-Event-ID": String(after) } : {};
  const res = sse.open(`${BASE}/api/live/${m.shareId}/stream`, { headers }, (client) => {
    client.on("event", (e) => {
      if (!e.id) return; // the first snapshot and heartbeats carry no id
      const seq = Number(e.id);
      const prev = lastId[m.shareId];
      if (prev !== undefined && seq > prev + 1) gaps.add(seq - prev - 1);
      lastId[m.shareId] = Math.max(prev ?? 0, seq);
      const message = JSON.parse(e.data);
      const at = Date.parse(message.snapshot.updatedAt);
      if (!Number.isNaN(at)) delivery.add(Date.now() - at);
    });
    client.on("error", () => client.close());
  });
  check(res, { "stream opened": (r) => r && r.status === 200 });
}

/** A short report for the workflow's run summary (S7 §6.5). */
export function handleSummary(data) {
  const v = (name, stat) => {
    const m = data.metrics[name];
    return m ? Math.round(m.values[stat]) : "n/a";
  };
  const sum = (a, b) => {
    const x = v(a, "p(95)");
    const y = v(b, "p(95)");
    return typeof x === "number" && typeof y === "number" ? x + y : "n/a";
  };
  const md = [
    "### Live load test (S7)",
    `- Scorers: ${SCORERS}, viewers: ${VIEWERS}, duration: ${DURATION}`,
    // Viewers and scorers are different VUs, so tap to viewer is the sum of the two p95s: an
    // upper bound on the p95 of the whole path.
    `- Tap to viewer p95 (at most): **${sum("sync_ack_ms", "live_delivery_ms")} ms** (sync ${v("sync_ack_ms", "p(95)")} ms + delivery ${v("live_delivery_ms", "p(95)")} ms)`,
    `- Gaps in event ids: **${v("live_gaps", "count")}**, reconnects: ${v("live_reconnects", "count")}`,
    `- Failed checks: ${data.metrics.checks ? data.metrics.checks.values.fails : "n/a"}`,
    "",
  ].join("\n");
  return { stdout: md, "summary.md": md, "summary.json": JSON.stringify(data, null, 2) };
}
