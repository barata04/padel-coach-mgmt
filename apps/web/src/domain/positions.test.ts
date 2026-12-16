import { describe, expect, it } from "vitest";
import { positionsFromSides } from "./match";

describe("positions from preferred sides (S9 D2)", () => {
  it("is known when one side tells, unknown otherwise", () => {
    expect(positionsFromSides("A", "drive", "reves")).toEqual({ drive: "A1", reves: "A2" });
    expect(positionsFromSides("B", "both", "drive")).toEqual({ drive: "B2", reves: "B1" });
    expect(positionsFromSides("A", "reves", undefined)).toEqual({ drive: "A2", reves: "A1" });
    expect(positionsFromSides("B", undefined, "reves")).toEqual({ drive: "B1", reves: "B2" });
    expect(positionsFromSides("A", "drive", "drive")).toBeNull();
    expect(positionsFromSides("A", "both", undefined)).toBeNull();
  });
});
