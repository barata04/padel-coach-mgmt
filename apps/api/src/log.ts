// Structured JSON logs (CLAUDE.md: trace ids, no personal data). Each line goes to stdout and,
// when telemetry is on, through the OpenTelemetry logs bridge with the active trace (S4 §3.5).
import { context, logs, SeverityNumber, trace } from "@opentelemetry/api";

export type Level = "debug" | "info" | "warn" | "error";

const SEVERITY: Record<Level, SeverityNumber> = {
  debug: SeverityNumber.DEBUG,
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
};

/** Keys whose values are personal data or credentials: never written, whatever they hold. */
const PERSONAL_KEY =
  /^(e-?mail|emails|name|display_?name|first_?name|last_?name|full_?name|nickname|phone|address|password|token|cookie|authorization|url)$/i;
const EMAIL = /[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]+/g;
export const REDACTED = "[redacted]";

/** Removes personal data: personal keys are dropped to a marker, emails in any string are masked. */
export function redact(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return value.replace(EMAIL, REDACTED);
  if (value === null || typeof value !== "object") return value;
  if (depth > 4) return REDACTED;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = PERSONAL_KEY.test(k) ? REDACTED : redact(v, depth + 1);
  }
  return out;
}

export type LogFields = Record<string, unknown>;
type Write = (line: string) => void;

const stdout: Write = (line) => process.stdout.write(`${line}\n`);

export function createLogger(write: Write = stdout) {
  const otel = () => logs.getLogger("padel-api");
  return function log(level: Level, msg: string, fields: LogFields = {}) {
    const clean = redact(fields) as LogFields;
    const span = trace.getSpan(context.active())?.spanContext();
    const ids =
      span && trace.isSpanContextValid(span)
        ? { trace_id: span.traceId, span_id: span.spanId }
        : {};
    write(
      JSON.stringify({
        time: new Date().toISOString(),
        level,
        msg: redact(msg),
        ...ids,
        ...clean,
      }),
    );
    otel().emit({
      severityNumber: SEVERITY[level],
      severityText: level.toUpperCase(),
      body: redact(msg) as string,
      attributes: Object.fromEntries(
        Object.entries(clean).map(([k, v]) => [
          k,
          typeof v === "object" && v !== null
            ? JSON.stringify(v)
            : (v as string | number | boolean),
        ]),
      ),
    });
  };
}

export const log = createLogger();
