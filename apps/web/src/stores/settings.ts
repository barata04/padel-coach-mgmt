// Device preferences (UI state only, ADR-014), kept in localStorage.
import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Language = "pt" | "en";
export type Theme = "light" | "dark";

interface Settings {
  language: Language;
  /** Manual toggle; never follows the system theme (S2 D4). */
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
