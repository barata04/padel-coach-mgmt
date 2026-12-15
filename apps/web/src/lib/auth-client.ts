// Better Auth's client, on the app's own origin under /api/auth (ADR-025), passkeys only (S3 D2).
import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  baseURL: typeof window === "undefined" ? "http://localhost" : window.location.origin,
  basePath: "/api/auth",
  plugins: [passkeyClient()],
});
