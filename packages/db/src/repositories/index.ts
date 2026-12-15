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
export { type Lease, type MatchInput, type SaveMatchResult, saveMatch } from "./matches.ts";
export {
  countUsers,
  deleteSetupToken,
  findUserByEmail,
  getSetupToken,
  putSetupToken,
} from "./owner.ts";
export { type PlayerInput, type SaveResult, savePlayer } from "./players.ts";
