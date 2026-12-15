// Keyboard shortcuts (S2 D8). Keys are matched by physical key (`event.code`), ignored while
// typing in a field, for auto-repeat, with Ctrl/Meta/Alt held, and when something else (e.g. a
// closing dialog) already handled the key.
import { useEffect, useRef } from "react";

export type ShortcutMap = Partial<Record<string, () => void>>;

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/** `map` keys are `KeyboardEvent.code` values, plus "?" for the help overlay. */
export function useShortcuts(map: ShortcutMap, enabled = true): void {
  const ref = useRef(map);
  ref.current = map;

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;
      const key = e.key === "?" ? "?" : e.code;
      const action = ref.current[key];
      if (!action) return;
      e.preventDefault();
      action();
    };
    // Listen from the next tick: when a dialog closes on Escape, re-enabling must not let that
    // same key event reach this listener.
    const timer = setTimeout(() => window.addEventListener("keydown", onKey), 0);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [enabled]);
}
