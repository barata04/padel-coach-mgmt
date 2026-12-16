import { z } from "zod";

/** `GET /api/auth-methods`: how the owner can sign in on this deployment (S4 §3.6). */
export const AuthMethods = z.object({
  passkey: z.literal(true),
  /** Magic links are on only when the server can send email. */
  magicLink: z.boolean(),
});

export type AuthMethods = z.infer<typeof AuthMethods>;
