// S4 §4: spans exist for a sync batch (HTTP server span with Postgres children), and the
// ADR-010 sync metrics are recorded. In-memory exporters; a real database.
import { context, metrics, SpanKind, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from "@opentelemetry/sdk-metrics";
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import { hasTestDatabase } from "@padel-coach-mgmt/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { instrumentPg } from "./telemetry.ts";
import { startTestApi, type TestApi } from "./test-support.ts";

const run = hasTestDatabase() ? describe : describe.skip;
const T0 = "2026-12-16T10:00:00.000Z";
const FORMAT = {
  bestOf: 3,
  gamesPerSet: 6,
  tieBreakAt: 6,
  tieBreakPoints: 7,
  deuceMode: "golden_point",
  finalSet: { kind: "match_tiebreak", points: 10 },
};

run("observability of a sync batch", () => {
  const spans = new InMemorySpanExporter();
  const metricExporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
  const reader = new PeriodicExportingMetricReader({
    exporter: metricExporter,
    exportIntervalMillis: 60_000,
  });
  let api: TestApi;

  beforeAll(async () => {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    trace.setGlobalTracerProvider(
      new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter: spans })] }),
    );
    metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
    instrumentPg();
    api = await startTestApi();
  });
  afterAll(async () => {
    await api?.t.drop();
    trace.disable();
    metrics.disable();
    context.disable();
  });

  it("traces the request and its queries, and records the batch metrics", async () => {
    const players = ["op1", "op2", "op3", "op4"];
    for (const p of players) {
      const r = await api.request("PUT", `/api/players/${p}`, {
        displayName: p,
        isGuest: true,
        createdAt: T0,
        updatedAt: T0,
      });
      expect(r.status).toBe(200);
    }
    const created = await api.request("PUT", "/api/matches/om1", {
      format: FORMAT,
      pairA: ["op1", "op2"],
      pairB: ["op3", "op4"],
      context: "friendly",
      createdAt: T0,
      updatedAt: T0,
    });
    expect(created.status).toBe(200);
    spans.reset();

    const events = [
      {
        type: "MatchStarted",
        firstServer: "A1",
        serveOrder: ["A1", "B1", "A2", "B2"],
        startSide: { A: "left" },
      },
      { type: "PointPlayed", winner: "A" },
      { type: "PointPlayed", winner: "B" },
    ].map((event, i) => ({
      clientSeq: i + 1,
      createdAt: T0,
      event: { id: `oe-${i}`, ...event },
    }));
    const r = await api.request("POST", "/api/matches/om1/events", { leaseEpoch: 1, events });
    expect(r.status).toBe(200);

    const finished = spans.getFinishedSpans();
    const server = finished.find(
      (s) => s.kind === SpanKind.SERVER && String(s.attributes["http.route"]).includes("events"),
    );
    expect(server, finished.map((s) => s.name).join(", ")).toBeDefined();
    expect(server?.attributes["url.full"]).not.toContain("?");
    const queries = finished.filter(
      (s) =>
        s.kind === SpanKind.CLIENT &&
        s.attributes["db.system.name"] === "postgresql" &&
        s.spanContext().traceId === server?.spanContext().traceId,
    );
    expect(queries.length).toBeGreaterThan(0);
    expect(queries.map((q) => q.attributes["db.operation.name"])).toContain("INSERT");
    // Parameterised text only: the event payloads are bound values, never in the span.
    for (const q of queries) expect(String(q.attributes["db.query.text"])).not.toContain("oe-0");

    await reader.forceFlush();
    const exported = metricExporter
      .getMetrics()
      .flatMap((rm) => rm.scopeMetrics.flatMap((sm) => sm.metrics));
    const byName = (n: string) => exported.filter((m) => m.descriptor.name === n);
    const batch = byName("padel.sync.batch.events").at(-1);
    expect(batch?.dataPoints[0]?.value).toMatchObject({ count: 1, sum: 3 });
    const ingested = byName("padel.sync.events").at(-1);
    expect(ingested?.dataPoints).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ attributes: { status: "accepted" }, value: 3 }),
      ]),
    );
    expect(byName("http.server.request.duration").length).toBeGreaterThan(0);
  });
});
