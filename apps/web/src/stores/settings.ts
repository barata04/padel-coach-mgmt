// Device preferences (UI state only, ADR-014), kept in localStorage.
import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Language = "pt" | "en";
/** `auto` follows the system (S3c D7, which replaces S2 D4's manual-only toggle). */
export type Theme = "light" | "dark" | "auto";

interface Settings {
  language: Language;
  /** Light by default; the scorer's scoreboard is dark in every theme (S3c D1, D7). */
  theme: Theme;
  /** Click sound on every point (off by default, S2 D4). */
  sound: boolean;
  /** Vibration on every point, where supported (off by default, S2 D4). */
  vibration: boolean;
  set: (patch: Partial<Omit<Settings, "set">>) => void;
}

export const useSettings = create<Settings>()(
  persist(
    (set) => ({
      language: "pt",
      theme: "light",
      sound: false,
      vibration: false,
      set: (patch) => set(patch),
    }),
    {
      name: "padel-coach-mgmt.settings",
      partialize: ({ language, theme, sound, vibration }) => ({
        language,
        theme,
        sound,
        vibration,
      }),
    },
  ),
);
