import type { Sides } from "./types.ts";

export const flipSides = (s: Sides): Sides => ({ A: s.A === "left" ? "right" : "left" });
