import { describe, expect, it } from "vitest";
import { checkResult } from "./FixtureDialog";

const rows = (...s: [string, string][]) => s.map(([A, B]) => ({ A, B }));
const filled = (r: { A: string; B: string }[]) =>
  r.filter((x) => x.A !== "" && x.B !== "").map((x) => ({ A: Number(x.A), B: Number(x.B) }));

describe("result-only scores (S8 D7)", () => {
  it("accepts a decided best of three, and refuses gaps, ties, extra or missing sets", () => {
    const check = (r: { A: string; B: string }[]) => checkResult(r, filled(r), 3);
    expect(check(rows(["6", "3"], ["6", "4"], ["", ""]))).toEqual({ winner: "A", valid: true });
    expect(check(rows(["6", "3"], ["3", "6"], ["1", "0"]))).toEqual({ winner: "A", valid: true });
    expect(check(rows(["6", "3"], ["", ""], ["6", "4"])).valid).toBe(false);
    expect(check(rows(["6", "6"], ["6", "4"], ["6", "4"])).valid).toBe(false);
    expect(check(rows(["6", "3"], ["6", "4"], ["6", "4"])).valid).toBe(false);
    expect(check(rows(["6", "3"], ["", ""], ["", ""])).valid).toBe(false);
  });
});
