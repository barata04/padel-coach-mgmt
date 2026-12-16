// Coach stats for one match (S9a): the shot mix and zones of each player's point-ending shots
// (L3, S9 D3, D4, D6), serve and return points (D7) and pressure points. Derived from the
// engine's point records only, like the summaries (S6 D3).
import type {
  MatchEvent,
  MatchFormat,
  PlayerRef,
  PointRecord,
  Team,
} from "@padel-coach-mgmt/scoring-engine";
import { replay } from "@padel-coach-mgmt/scoring-engine";

const PLAYERS: readonly PlayerRef[] = ["A1", "A2", "B1", "B2"];
const teamOf = (p: PlayerRef): Team => (p.startsWith("A") ? "A" : "B");

export interface ShotCount {
  /** Winners and aces with this shot. */
  readonly winners: number;
  /** Forced and unforced errors and double faults with this shot. */
  readonly errors: number;
}

export interface ZoneCount {
  /** Points the player's pair won with a shot hit from this zone. */
  readonly won: number;
  readonly lost: number;
}

export interface Tally {
  readonly points: number;
  readonly won: number;
}

export interface PlayerCoach {
  /** By shot code: the points this player ended with that shot. */
  readonly shots: Readonly<Record<string, ShotCount>>;
  /** By zone code: where this player's point-ending shots were hit from. */
  readonly zones: Readonly<Record<string, ZoneCount>>;
  /** L1 points on serve, and L2 aces and double faults. */
  readonly serve: Tally & { readonly aces: number; readonly doubleFaults: number };
  /** Points this player received; only for points whose receiver is known (S9 D2). */
  readonly return: Tally;
  /** Break, set, match and decisive points the player served or received. */
  readonly pressure: Tally;
}

export interface CoachReport {
  readonly points: number;
  /** Points whose receiver is known: return stats count only these. */
  readonly receiverKnown: number;
  /** Points with a shot (L3). */
  readonly tagged: number;
  /** Tagged points with no player to credit. */
  readonly unattributed: number;
  readonly players: Readonly<Record<PlayerRef, PlayerCoach>>;
}

const isPressure = (p: PointRecord) =>
  p.flags.isBreakPoint.length > 0 ||
  p.flags.isSetPoint.length > 0 ||
  p.flags.isMatchPoint.length > 0 ||
  p.flags.isDecisivePoint;

const isWinner = (p: PointRecord) => p.detail?.outcome === "winner" || p.detail?.outcome === "ace";

/** The coach stats of a set of point records (one match, or many, S9b). */
export function coachOf(points: readonly PointRecord[]): CoachReport {
  const players = Object.fromEntries(
    PLAYERS.map((ref) => {
      const team = teamOf(ref);
      const shots: Record<string, { winners: number; errors: number }> = {};
      const zones: Record<string, { won: number; lost: number }> = {};
      for (const p of points) {
        if (p.detail?.byPlayer !== ref || !p.detail.outcome) continue;
        const shot = p.detail.shotType;
        if (shot) {
          const s = shots[shot] ?? { winners: 0, errors: 0 };
          shots[shot] = s;
          if (isWinner(p)) s.winners++;
          else s.errors++;
        }
        const zone = p.detail.zone;
        if (zone) {
          const z = zones[zone] ?? { won: 0, lost: 0 };
          zones[zone] = z;
          if (p.winner === team) z.won++;
          else z.lost++;
        }
      }
      const served = points.filter((p) => p.server === ref);
      const received = points.filter((p) => p.receiver === ref);
      const pressure = points.filter(
        (p) => isPressure(p) && (p.server === ref || p.receiver === ref),
      );
      const coach: PlayerCoach = {
        shots,
        zones,
        serve: {
          points: served.length,
          won: served.filter((p) => p.winner === team).length,
          aces: served.filter((p) => p.detail?.outcome === "ace").length,
          doubleFaults: served.filter((p) => p.detail?.outcome === "double_fault").length,
        },
        return: {
          points: received.length,
          won: received.filter((p) => p.winner === team).length,
        },
        pressure: {
          points: pressure.length,
          won: pressure.filter((p) => p.winner === team).length,
        },
      };
      return [ref, coach];
    }),
  ) as Record<PlayerRef, PlayerCoach>;
  const tagged = points.filter((p) => p.detail?.shotType);
  return {
    points: points.length,
    receiverKnown: points.filter((p) => p.receiver !== null).length,
    tagged: tagged.length,
    unattributed: tagged.filter((p) => !p.detail?.byPlayer || !p.detail.outcome).length,
    players,
  };
}

/** One match's coach stats; `events` is its log as stored (voids included). */
export function coachReport(format: MatchFormat, events: readonly MatchEvent[]): CoachReport {
  const r = replay(format, events);
  if (!r.ok) throw new Error(`Invalid match log: ${r.error.code} at ${r.error.eventId}`);
  return coachOf(r.points);
}
