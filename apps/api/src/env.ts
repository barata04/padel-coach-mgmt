import { z } from "zod";

/** The API's configuration, from the environment. Secrets come from SOPS-encrypted files (ADR-010). */
export const Env = z.object({
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.url(),
  /** Signs session cookies. At least 32 characters. */
  BETTER_AUTH_SECRET: z.string().min(32),
  /** The single owner account (S3 D9). Only this email can register (S3 D2). */
  OWNER_EMAIL: z.email(),
  /** The web app's origin, which also serves /api (ADR-025), e.g. https://padel.example.com */
  APP_ORIGIN: z.url(),
  /** Optional fixed setup token, for development and tests. Random otherwise. */
  OWNER_SETUP_TOKEN: z.string().min(24).optional(),
  /**
   * Seconds to keep serving after SIGTERM while readiness fails, so the proxy's health checks
   * move traffic to the new container before this one closes (zero-downtime rollouts, S4 §3.2).
   */
  SHUTDOWN_DRAIN_SECONDS: z.coerce.number().min(0).max(60).default(0),
  /** Live stream limits per instance and per client (S5 D7); a load test (S7) tunes them. */
  LIVE_MAX_STREAMS: z.coerce.number().int().min(1).default(2000),
  LIVE_MAX_PER_IP: z.coerce.number().int().min(1).default(20),
  /**
   * The header carrying the client's address, set by the proxy in front (S7): Cloudflare's
   * cf-connecting-ip in production, x-forwarded-for behind the AWS load balancer.
   */
  CLIENT_IP_HEADER: z.enum(["cf-connecting-ip", "x-forwarded-for"]).default("cf-connecting-ip"),
  /** The OpenTelemetry collector's OTLP/HTTP URL (S4 §3.5). Telemetry is off without it. */
  OTEL_EXPORTER_OTLP_ENDPOINT: z.url().optional(),
  /** The release's commit sha, reported as service.version. */
  OTEL_SERVICE_VERSION: z.string().optional(),
  /** production, staging, ... reported as deployment.environment.name. */
  APP_ENV: z.string().optional(),
  /**
   * SMTP for magic links (Amazon SES, S4 D16). Magic links are on only when all four are set
   * (S4 §3.6). MAIL_FROM is the sender, e.g. no-reply@padel.example.com.
   */
  SMTP_HOST: z.string().min(1).optional(),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_USER: z.string().min(1).optional(),
  SMTP_PASSWORD: z.string().min(1).optional(),
  MAIL_FROM: z.email().optional(),
});
export type Env = z.infer<typeof Env>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const r = Env.safeParse(source);
  if (!r.success) {
    // Names only: values may be secrets.
    const names = r.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid environment: ${names}`);
  }
  return r.data;
}
