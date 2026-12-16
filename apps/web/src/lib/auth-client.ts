// Better Auth's client, on the app's own origin under /api/auth (ADR-025): passkeys (S3 D2) and
// magic links when the server can send email (S4 §3.6).
import { passkeyClient } from "@better-auth/passkey/client";
import { magicLinkClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  baseURL: typeof window === "undefined" ? "http://localhost" : window.location.origin,
  basePath: "/api/auth",
  plugins: [passkeyClient(), magicLinkClient()],
});
