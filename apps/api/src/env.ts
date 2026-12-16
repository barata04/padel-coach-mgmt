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
