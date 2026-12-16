// Builds logs for hand-counted fixtures. Serve order A1, B1, A2, B2: A1 serves game 1.
import type {
  MatchEvent,
  MatchFormat,
  PlayerRef,
  PointOutcomeKind,
  Team,
} from "@padel-coach-mgmt/scoring-engine";

export const format = (over: Partial<MatchFormat> = {}): MatchFormat => ({
  bestOf: 1,
  gamesPerSet: 2,
  tieBreakAt: 2,
  tieBreakPoints: 7,
  deuceMode: "advantage",
  finalSet: { kind: "standard" },
  ...over,
});

export class Log {
  readonly events: MatchEvent[] = [];
  private n = 0;
  private id = () => `e${++this.n}`;

  constructor() {
    this.events.push({
      type: "MatchStarted",
      id: this.id(),
      firstServer: "A1",
      serveOrder: ["A1", "B1", "A2", "B2"],
      startSide: { A: "left" },
    });
  }

  /** One point per character, spaces ignored. Returns the ids of the points. */
  points(seq: string): string[] {
    return [...seq.replace(/\s/g, "")].map((c) => {
      const id = this.id();
      this.events.push({ type: "PointPlayed", id, winner: c as Team });
      return id;
    });
  }

  tag(
    target: string,
    outcome: PointOutcomeKind,
    byPlayer?: PlayerRef,
    l3: { shotType?: string; zone?: string } = {},
  ): this {
    this.events.push({
      type: "PointAnnotated",
      id: this.id(),
      targetEventId: target,
      outcome,
      ...(byPlayer ? { byPlayer } : {}),
      ...l3,
    });
    return this;
  }

  /** Drive and revés for a pair (S9 D2). */
  positions(team: Team, drive: PlayerRef, reves: PlayerRef): this {
    this.events.push({ type: "PositionsSet", id: this.id(), team, drive, reves });
    return this;
  }

  void(target: string): this {
    this.events.push({ type: "PointVoided", id: this.id(), targetEventId: target });
    return this;
  }
}
