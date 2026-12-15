import { act, fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useShortcuts } from "./useShortcuts";

async function mount(ui: React.ReactElement) {
  const r = render(ui);
  await act(() => new Promise((resolve) => setTimeout(resolve, 1)));
  return r;
}

function Harness({ onLeft, enabled = true }: { onLeft: () => void; enabled?: boolean }) {
  useShortcuts({ ArrowLeft: onLeft }, enabled);
  return <input aria-label="name" />;
}

describe("useShortcuts (S2 D8)", () => {
  it("fires on the physical key", async () => {
    const onLeft = vi.fn();
    await mount(<Harness onLeft={onLeft} />);
    fireEvent.keyDown(window, { code: "ArrowLeft", key: "ArrowLeft" });
    expect(onLeft).toHaveBeenCalledTimes(1);
  });

  it("ignores auto-repeat, modifiers, handled keys and typing in a field", async () => {
    const onLeft = vi.fn();
    const { getByLabelText } = await mount(<Harness onLeft={onLeft} />);
    fireEvent.keyDown(window, { code: "ArrowLeft", repeat: true });
    fireEvent.keyDown(window, { code: "ArrowLeft", ctrlKey: true });
    const handled = new KeyboardEvent("keydown", { code: "ArrowLeft", cancelable: true });
    handled.preventDefault();
    window.dispatchEvent(handled);
    fireEvent.keyDown(getByLabelText("name"), { code: "ArrowLeft" });
    expect(onLeft).not.toHaveBeenCalled();
  });

  it("does nothing when disabled", async () => {
    const onLeft = vi.fn();
    await mount(<Harness onLeft={onLeft} enabled={false} />);
    fireEvent.keyDown(window, { code: "ArrowLeft" });
    expect(onLeft).not.toHaveBeenCalled();
  });
});
