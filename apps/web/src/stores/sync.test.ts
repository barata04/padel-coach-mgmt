import { describe, expect, it } from "vitest";
import { backoffMs } from "./sync";

describe("backoffMs", () => {
  it("doubles from 2 s up to 5 minutes, with jitter between half and all of it", () => {
    expect(backoffMs(1, () => 1)).toBe(2000);
    expect(backoffMs(2, () => 1)).toBe(4000);
    expect(backoffMs(4, () => 0)).toBe(8000);
    expect(backoffMs(30, () => 1)).toBe(300_000);
  });
});
