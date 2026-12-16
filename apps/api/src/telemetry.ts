// OpenTelemetry for the API (S4 §3.5, ADR-010): traces, metrics and logs over OTLP/HTTP to the
// collector, which forwards them to Grafana Cloud. Off unless OTEL_EXPORTER_OTLP_ENDPOINT is set.
//
// The API ships as one bundled file (tsdown), so instrumentations that hook `require`/`import`
// can't see its modules. HTTP spans come from Hono's middleware (app.ts) and Postgres spans from
// `instrumentPg` below, which wraps the bundled driver directly (S4 §9 B13).
import {
  type Context,
  context,
  logs,
  metrics,
  propagation,
  SpanKind,
  SpanStatusCode,
  type Tracer,
  trace,
} from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchLogRecordProcessor, LoggerProvider } from "@opentelemetry/sdk-logs";
import { MeterProvider, PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { BatchSpanProcessor, TracerProvider } from "@opentelemetry/sdk-trace";
import pg from "pg";

export const SERVICE_NAME = "padel-api";

export interface TelemetryConfig {
  /** The collector's OTLP/HTTP base URL, e.g. http://otel-collector:4318. */
  readonly endpoint?: string | undefined;
  readonly serviceVersion?: string | undefined;
  readonly environment?: string | undefined;
}

export interface Telemetry {
  readonly enabled: boolean;
  shutdown(): Promise<void>;
}

/** Starts the SDK before the app is created, so the app's tracers and meters are real ones. */
export function startTelemetry(config: TelemetryConfig): Telemetry {
  if (!config.endpoint) return { enabled: false, shutdown: async () => {} };
  const base = config.endpoint.replace(/\/+$/, "");
  const resource = resourceFromAttributes({
    "service.name": SERVICE_NAME,
    "service.version": config.serviceVersion ?? "dev",
    "deployment.environment.name": config.environment ?? "production",
  });

  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());

  const tracerProvider = new TracerProvider({
    resource,
    spanProcessors: [
      new BatchSpanProcessor({ exporter: new OTLPTraceExporter({ url: `${base}/v1/traces` }) }),
    ],
  });
  trace.setGlobalTracerProvider(tracerProvider);

  const meterProvider = new MeterProvider({
    resource,
    readers: [
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter({ url: `${base}/v1/metrics` }),
        exportIntervalMillis: 30_000,
      }),
    ],
  });
  metrics.setGlobalMeterProvider(meterProvider);

  const loggerProvider = new LoggerProvider({
    resource,
    processors: [
      new BatchLogRecordProcessor({ exporter: new OTLPLogExporter({ url: `${base}/v1/logs` }) }),
    ],
  });
  logs.setGlobalLoggerProvider(loggerProvider);

  instrumentPg();

  return {
    enabled: true,
    async shutdown() {
      await Promise.allSettled([
        tracerProvider.shutdown(),
        meterProvider.shutdown(),
        loggerProvider.shutdown(),
      ]);
    },
  };
}

type QueryFn = (...args: unknown[]) => unknown;
const PATCHED = Symbol.for("padel.pg.instrumented");

/**
 * Wraps pg's `Client.prototype.query` (pools use it too) with a client span per query, only
 * inside a trace (a request), so the dedicated LISTEN connection and startup stay quiet.
 * The span carries the parameterised SQL text, never the values.
 */
export function instrumentPg(tracer: Tracer = trace.getTracer(`${SERVICE_NAME}/pg`)): void {
  const proto = pg.Client.prototype as unknown as Record<string | symbol, unknown>;
  if (proto[PATCHED]) return;
  const original = proto.query as QueryFn;
  proto[PATCHED] = true;
  proto.query = function query(this: unknown, ...args: unknown[]) {
    const first = args[0] as { text?: unknown; submit?: unknown } | string | undefined;
    const text = typeof first === "string" ? first : first?.text;
    const parent: Context = context.active();
    if (typeof text !== "string" || typeof (first as { submit?: unknown })?.submit === "function") {
      return original.apply(this, args);
    }
    if (!trace.getSpan(parent)) return original.apply(this, args);

    const operation = text.trimStart().split(/\s+/, 1)[0]?.toUpperCase() || "QUERY";
    const span = tracer.startSpan(
      operation,
      {
        kind: SpanKind.CLIENT,
        attributes: {
          "db.system.name": "postgresql",
          "db.operation.name": operation,
          "db.query.text": text,
        },
      },
      parent,
    );
    const finish = (err?: unknown) => {
      if (err) {
        span.setStatus({ code: SpanStatusCode.ERROR });
        span.setAttribute("error.type", (err as { code?: string })?.code ?? "query_error");
      }
      span.end();
    };

    const last = args[args.length - 1];
    if (typeof last === "function") {
      const callback = last as (err: unknown, res: unknown) => void;
      args[args.length - 1] = (err: unknown, res: unknown) => {
        finish(err);
        callback(err, res);
      };
      return context.with(parent, () => original.apply(this, args));
    }
    const result = context.with(parent, () => original.apply(this, args));
    if (result && typeof (result as Promise<unknown>).then === "function") {
      return (result as Promise<unknown>).then(
        (res) => {
          finish();
          return res;
        },
        (err) => {
          finish(err);
          throw err;
        },
      );
    }
    finish();
    return result;
  };
}
