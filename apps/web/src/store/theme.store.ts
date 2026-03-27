"use client";

import { create } from "zustand";
import type { ThemePreference } from "@/lib/types";
import {
  applyThemePreference,
  defaultThemePreference,
  persistThemePreference,
  readStoredThemePreference
} from "@/lib/theme";

interface ThemeState {
  initialized: boolean;
  preference: ThemePreference;
  init: () => void;
  setPreference: (preference: ThemePreference) => void;
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  initialized: false,
  preference: defaultThemePreference,
  init: () => {
    if (get().initialized) {
      return;
    }

    const preference = readStoredThemePreference();
    applyThemePreference(preference);
    set({ initialized: true, preference });
  },
  setPreference: (preference) => {
    applyThemePreference(preference);
    persistThemePreference(preference);
    set({ preference, initialized: true });
  }
}));
