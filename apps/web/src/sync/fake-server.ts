// An in-memory stand-in for the sync API, following the protocol of S3 §3, for unit tests.
// The real server is tested against Postgres in apps/api.
import type { ApiCall, ApiResponse } from "./api";

interface StoredEvent {
  eventId: string;
  clientSeq: number;
  payload: string;
}

export class FakeServer {
  players = new Map<string, unknown>();
  matches = new Map<string, { lease: { deviceId: string; epoch: number } }>();
  events = new Map<string, StoredEvent[]>();
  calls: { method: string; path: string; count?: number }[] = [];

  /** The next answer to force, by path pattern. */
  status: "up" | "down" | "signed_out" = "up";
  /** Apply the next push, then lose the response (a crash mid-sync). */
  loseNextPushResponse = false;
  /** Reject the event with this id as the scoring engine would. */
  engineRejects = new Set<string>();

  api: ApiCall = async (method, path, body, deviceId): Promise<ApiResponse> => {
    if (this.status === "down") throw new TypeError("Failed to fetch");
    if (this.status === "signed_out")
      return { status: 401, body: { code: "UNAUTHENTICATED", message: "" } };
    const parts = path.split("/").filter(Boolean);
    const b = body as Record<string, unknown>;
    this.calls.push({ method, path, count: Array.isArray(b.events) ? b.events.length : undefined });

    if (parts[0] === "players") {
      this.players.set(parts[1] ?? "", body);
      return { status: 200, body: { result: "applied" } };
    }
    const id = parts[1] ?? "";
    if (parts.length === 2) {
      const existing = this.matches.get(id);
      if (existing && existing.lease.deviceId !== deviceId) {
        return {
          status: 409,
          body: { code: "LEASE_LOST", message: "taken", lease: existing.lease },
        };
      }
      const lease = existing?.lease ?? { deviceId, epoch: 1 };
      this.matches.set(id, { lease });
      return { status: 200, body: { result: existing ? "updated" : "created", lease } };
    }

    const match = this.matches.get(id);
    if (!match) return { status: 404, body: { code: "MATCH_NOT_FOUND", message: "" } };
    if (match.lease.deviceId !== deviceId) {
      return { status: 409, body: { code: "LEASE_LOST", message: "taken", lease: match.lease } };
    }
    const log = this.events.get(id) ?? [];
    this.events.set(id, log);
    const incoming = (b.events as { clientSeq: number; event: { id: string } }[]).toSorted(
      (x, y) => x.clientSeq - y.clientSeq,
    );
    const results: unknown[] = [];
    let halted = false;
    for (const e of incoming) {
      const known = log.find((s) => s.eventId === e.event.id);
      if (halted) {
        results.push({
          eventId: e.event.id,
          status: "rejected",
          code: "PRECEDING_EVENT_REJECTED",
          message: "",
        });
      } else if (known) {
        results.push({ eventId: e.event.id, status: "accepted", seq: log.indexOf(known) + 1 });
      } else if (e.clientSeq !== log.length + 1) {
        return {
          status: 409,
          body: { code: "OUT_OF_ORDER", message: "", expectedClientSeq: log.length + 1 },
        };
      } else if (this.engineRejects.has(e.event.id)) {
        results.push({
          eventId: e.event.id,
          status: "rejected",
          code: "ENGINE_REJECTED:X",
          message: "no",
        });
        halted = true;
      } else {
        log.push({ eventId: e.event.id, clientSeq: e.clientSeq, payload: JSON.stringify(e.event) });
        results.push({ eventId: e.event.id, status: "accepted", seq: log.length });
      }
    }
    if (this.loseNextPushResponse) {
      this.loseNextPushResponse = false;
      throw new TypeError("Failed to fetch");
    }
    return { status: 200, body: { results } };
  };
}
