// @padel-coach-mgmt/scoring-engine: a pure, dependency-free scoring engine (ADR-001, ADR-002).
// Spec: docs/specs/S1-scoring-engine.md
export { apply, effectiveEvents, initialState, replay } from "./engine.ts";
export * from "./presets.ts";
export type * from "./types.ts";
