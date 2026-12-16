// An in-memory stand-in for the sync API, following the protocol of S3 §3, for unit tests.
// The real server is tested against Postgres in apps/api.
import type { ApiCall, ApiResponse } from "./api";

interface StoredEvent {
  eventId: string;
  clientSeq: number;
  payload: string;
  deviceId: string;
  createdAt: string;
}

type Lease = { deviceId: string; epoch: number };
type Row = Record<string, unknown> & { change: number };

export class FakeServer {
  players = new Map<string, Row>();
  tournaments = new Map<string, Row>();
  matches = new Map<string, Row & { lease: Lease }>();
  private change = 0;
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
    const [route = "", query = ""] = path.split("?");
    const parts = route.split("/").filter(Boolean);
    const b = (body ?? {}) as Record<string, unknown>;
    this.calls.push({ method, path, count: Array.isArray(b.events) ? b.events.length : undefined });
    if (method === "GET") return this.get(parts, new URLSearchParams(query));

    if (parts[0] === "players" || parts[0] === "tournaments") {
      const table = parts[0] === "players" ? this.players : this.tournaments;
      const id = parts[1] ?? "";
      const known = table.get(id);
      if (known && String(known.updatedAt) >= String(b.updatedAt)) {
        return { status: 200, body: { result: "stale" } };
      }
      table.set(id, { ...b, id, change: ++this.change });
      return { status: 200, body: { result: "applied" } };
    }
    const id = parts[1] ?? "";
    if (parts[2] === "lease" && parts[3] === "takeover") {
      const match = this.matches.get(id);
      if (!match) return { status: 404, body: { code: "MATCH_NOT_FOUND", message: "" } };
      if (match.lease.deviceId !== deviceId) {
        match.lease = { deviceId, epoch: match.lease.epoch + 1 };
        match.change = ++this.change;
      }
      return { status: 200, body: { lease: match.lease } };
    }
    if (parts.length === 2) {
      const existing = this.matches.get(id);
      if (existing && existing.lease.deviceId !== deviceId) {
        return {
          status: 409,
          body: { code: "LEASE_LOST", message: "taken", lease: existing.lease },
        };
      }
      const lease = existing?.lease ?? { deviceId, epoch: 1 };
      this.matches.set(id, { ...b, id, lease, change: ++this.change });
      return { status: 200, body: { result: existing ? "updated" : "created", lease } };
    }

    const match = this.matches.get(id);
    if (!match) return { status: 404, body: { code: "MATCH_NOT_FOUND", message: "" } };
    if (match.lease.deviceId !== deviceId) {
      return { status: 409, body: { code: "LEASE_LOST", message: "taken", lease: match.lease } };
    }
    if (b.leaseEpoch !== match.lease.epoch) {
      return { status: 409, body: { code: "STALE_EPOCH", message: "old", lease: match.lease } };
    }
    const log = this.events.get(id) ?? [];
    this.events.set(id, log);
    const incoming = (
      b.events as { clientSeq: number; createdAt: string; event: { id: string } }[]
    ).toSorted((x, y) => x.clientSeq - y.clientSeq);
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
        log.push({
          eventId: e.event.id,
          clientSeq: e.clientSeq,
          payload: JSON.stringify(e.event),
          deviceId,
          createdAt: e.createdAt,
        });
        match.change = ++this.change;
        results.push({ eventId: e.event.id, status: "accepted", seq: log.length });
      }
    }
    if (this.loseNextPushResponse) {
      this.loseNextPushResponse = false;
      throw new TypeError("Failed to fetch");
    }
    return { status: 200, body: { results } };
  };

  /** Moves the lease as if another device took over. */
  takeOverAs(matchId: string, deviceId: string) {
    const match = this.matches.get(matchId);
    if (!match) throw new Error(`no match ${matchId}`);
    match.lease = { deviceId, epoch: match.lease.epoch + 1 };
    match.change = ++this.change;
  }

  private get(parts: string[], query: URLSearchParams): ApiResponse {
    const after = Number(query.get("after") ?? 0);
    const page = (rows: Iterable<Row>, map: (r: Row) => unknown) => {
      const items = [...rows].filter((r) => r.change > after).sort((x, y) => x.change - y.change);
      return {
        status: 200,
        body: {
          items: items.map(({ change: _c, ...r }) => map(r as Row)),
          cursor: items.length ? String(items.at(-1)?.change) : (query.get("after") ?? null),
          more: false,
        },
      };
    };
    if (parts[0] === "players" && parts.length === 1) {
      return page(this.players.values(), (p) => ({ ...p, deletedAt: p.deletedAt ?? null }));
    }
    if (parts[0] === "tournaments" && parts.length === 1) {
      return page(this.tournaments.values(), (t) => ({
        ...t,
        startsOn: t.startsOn ?? null,
        endsOn: t.endsOn ?? null,
        venue: t.venue ?? null,
        deletedAt: t.deletedAt ?? null,
      }));
    }
    if (parts[0] === "matches" && parts.length === 1) {
      return page(this.matches.values(), (m) => ({
        ...m,
        venue: m.venue ?? null,
        court: m.court ?? null,
        scheduledAt: m.scheduledAt ?? null,
        deletedAt: m.deletedAt ?? null,
        lastSeq: this.events.get(String(m.id))?.length ?? 0,
      }));
    }
    const match = this.matches.get(parts[1] ?? "");
    if (!match) return { status: 404, body: { code: "MATCH_NOT_FOUND", message: "" } };
    if (parts[2] === "lease") return { status: 200, body: { lease: match.lease } };
    const afterSeq = Number(query.get("afterSeq") ?? 0);
    const log = this.events.get(parts[1] ?? "") ?? [];
    return {
      status: 200,
      body: {
        events: log.slice(afterSeq).map((e, i) => ({
          seq: afterSeq + i + 1,
          deviceId: e.deviceId,
          createdAt: e.createdAt,
          event: JSON.parse(e.payload),
        })),
        more: false,
      },
    };
  }
}
