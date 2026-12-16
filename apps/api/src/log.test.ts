import { context, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import { describe, expect, it } from "vitest";
import { createLogger, REDACTED, redact } from "./log.ts";

describe("log redaction (no personal data in logs)", () => {
  it("drops personal keys and masks emails anywhere", () => {
    const lines: string[] = [];
    const log = createLogger((l) => lines.push(l));
    log("info", "sent to ana@example.com", {
      email: "ana@example.com",
      name: "Ana Silva",
      displayName: "Ana",
      matchId: "m-1",
      nested: { players: [{ name: "Rui", id: "p-1" }], note: "ask rui@example.org" },
      token: "secret",
    });
    const out = lines.join("\n");
    expect(out).not.toMatch(/@example\./);
    expect(out).not.toContain("Ana");
    expect(out).not.toContain("Rui");
    expect(out).not.toContain("secret");
    const entry = JSON.parse(lines[0] ?? "{}");
    expect(entry).toMatchObject({ level: "info", matchId: "m-1", email: REDACTED });
    expect(entry.nested.players[0]).toEqual({ name: REDACTED, id: "p-1" });
  });

  it("keeps ids, numbers and booleans", () => {
    expect(redact({ seq: 3, ok: true, deviceId: "d-1" })).toEqual({
      seq: 3,
      ok: true,
      deviceId: "d-1",
    });
  });

  it("adds the active trace and span ids", () => {
    const manager = new AsyncLocalStorageContextManager().enable();
    context.setGlobalContextManager(manager);
    const provider = new TracerProvider({
      spanProcessors: [new SimpleSpanProcessor({ exporter: new InMemorySpanExporter() })],
    });
    const span = provider.getTracer("t").startSpan("s");
    const lines: string[] = [];
    const log = createLogger((l) => lines.push(l));
    context.with(trace.setSpan(context.active(), span), () => log("info", "inside"));
    span.end();
    context.disable();
    expect(JSON.parse(lines[0] ?? "{}")).toMatchObject({
      trace_id: span.spanContext().traceId,
      span_id: span.spanContext().spanId,
    });
  });
});
