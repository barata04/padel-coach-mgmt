import { describe, expect, it } from "vitest";
import { outcomesFor, pairForOutcome } from "./L2Strip";

describe("L2 strip choices (S6 D4)", () => {
  it("offers an ace when the serving pair won, a double fault when it lost", () => {
    expect(outcomesFor({ eventId: "p", winner: "A", server: "A1" })).toContain("ace");
    expect(outcomesFor({ eventId: "p", winner: "B", server: "A1" })).toEqual([
      "winner",
      "forced_error",
      "unforced_error",
      "double_fault",
    ]);
  });

  it("names the winners for a winner and the losers for an error", () => {
    const t = { eventId: "p", winner: "B", server: "A2" } as const;
    expect(pairForOutcome(t, "winner")).toBe("B");
    expect(pairForOutcome(t, "unforced_error")).toBe("A");
    expect(pairForOutcome(t, "forced_error")).toBe("A");
  });
});
