import { beforeEach, describe, expect, it } from "vitest";
import { REDO_BAR_MS, TAP_GUARD_MS, useScoringUi } from "./scoring";

const ui = () => useScoringUi.getState();

beforeEach(() => {
  useScoringUi.setState({ lastPointTapAt: Number.NEGATIVE_INFINITY, redo: null });
});

describe("tap guard (S2 D3)", () => {
  it("ignores a second tap within 600 ms, on either button", () => {
    expect(ui().acceptPointTap(1000)).toBe(true);
    expect(ui().acceptPointTap(1000 + TAP_GUARD_MS - 1)).toBe(false);
    expect(ui().acceptPointTap(1000 + TAP_GUARD_MS)).toBe(true);
  });
});

describe("redo stack (S2 D3)", () => {
  it("stacks undone points; only the latest is redone; the bar lasts 5 s", () => {
    ui().pushUndone("m1", { winner: "A" }, 0);
    ui().pushUndone("m1", { winner: "B" }, 100);
    expect(ui().redo?.visibleUntil).toBe(100 + REDO_BAR_MS);
    expect(ui().popUndone("m1")).toEqual({ winner: "B" });
    expect(ui().popUndone("m1")).toEqual({ winner: "A" });
    expect(ui().popUndone("m1")).toBeUndefined();
  });

  it("starts a new stack for another match", () => {
    ui().pushUndone("m1", { winner: "A" }, 0);
    ui().pushUndone("m2", { winner: "B" }, 0);
    expect(ui().popUndone("m1")).toBeUndefined();
    expect(ui().popUndone("m2")).toEqual({ winner: "B" });
  });
});
