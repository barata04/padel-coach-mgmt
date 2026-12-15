import { z } from "zod";

/** Response body of the API's `GET /healthz` (liveness) and `GET /readyz` (readiness). */
export const HealthResponse = z.object({
  status: z.enum(["ok", "unavailable"]),
});

export type HealthResponse = z.infer<typeof HealthResponse>;
