// Repository layer (ADR-006): the only way the API touches the database.
// Route handlers never import Drizzle directly.
export {
  type EventResult,
  type IncomingEvent,
  listEvents,
  type PushOutcome,
  pushEvents,
  type ValidateEvents,
} from "./events.ts";
export {
  eventsAfter,
  findOwnedMatch,
  findSharedMatch,
  getShare,
  isStillShared,
  type ShareResult,
  type StreamMatch,
  setShare,
} from "./live.ts";
export {
  getLease,
  type Lease,
  type LeaseResult,
  type MatchInput,
  type SaveMatchResult,
  saveMatch,
  takeOver,
} from "./matches.ts";
export {
  countPasskeys,
  countUsers,
  deleteSetupToken,
  ensureOwner,
  findUserByEmail,
  getSetupToken,
  ping,
  putSession,
  putSetupToken,
  soleUser,
  tryRecordMagicLinkSend,
} from "./owner.ts";
export { type PlayerInput, type SaveResult, savePlayer } from "./players.ts";
export {
  type MatchChange,
  matchesChangedSince,
  type Page,
  type PlayerChange,
  playersChangedSince,
} from "./pull.ts";
export {
  listSummaries,
  type MatchLog,
  matchLog,
  replaceSummaries,
  type SqlExecutor,
  type StoredSummary,
  type SummaryRow,
  sqlExecutor,
} from "./summaries.ts";
export {
  findSharedTournament,
  getTournamentShare,
  type SharedTournament,
  saveTournament,
  setTournamentShare,
  sharedTournamentId,
  type TournamentChange,
  type TournamentInput,
  type TournamentShareResult,
  tournamentOfMatch,
  tournamentsChangedSince,
} from "./tournaments.ts";
