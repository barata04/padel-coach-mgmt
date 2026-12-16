// A Better Auth session cookie for the load test's scorers (S7 §2, B-row): the seed stores a
// session for the owner with a token the workflow made, and k6 sends this cookie. It signs
// the token the way Better Auth does (HMAC-SHA256, base64), and an API test checks that the
// real auth accepts it, so a Better Auth change can't break it silently.
import { createHmac } from "node:crypto";

export const SESSION_COOKIE = "better-auth.session_token";

/** `name=value` for a Cookie header. `secure` adds the __Secure- prefix used over HTTPS. */
export function sessionCookie(token: string, secret: string, secure: boolean): string {
  const signature = createHmac("sha256", secret).update(token).digest("base64");
  return `${secure ? "__Secure-" : ""}${SESSION_COOKIE}=${encodeURIComponent(`${token}.${signature}`)}`;
}
