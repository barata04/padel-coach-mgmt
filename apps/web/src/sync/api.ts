// The API is on the app's own origin, under /api (ADR-025), with first-party session cookies.
import { DEVICE_ID_HEADER } from "@padel-coach-mgmt/contracts";

export interface ApiResponse {
  readonly status: number;
  readonly body: unknown;
}

export type ApiCall = (
  method: "GET" | "PUT" | "POST",
  path: string,
  body: unknown,
  deviceId: string,
) => Promise<ApiResponse>;

/** Network failures throw; every HTTP answer, error or not, is returned. */
export const callApi: ApiCall = async (method, path, body, deviceId) => {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: "same-origin",
    headers: {
      [DEVICE_ID_HEADER]: deviceId,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  return { status: res.status, body: parsed };
};
