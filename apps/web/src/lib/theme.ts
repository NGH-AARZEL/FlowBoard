import type { ThemePreference } from "@/lib/types";

export const themeStorageKey = "flowboard-theme-preference";

export const defaultThemePreference: ThemePreference = "LIGHT";

export const applyThemePreference = (preference: ThemePreference) => {
  if (typeof document === "undefined") {
    return;
  }

  const resolvedTheme = preference === "DARK" ? "dark" : "light";
  document.documentElement.dataset.theme = resolvedTheme;
  document.documentElement.style.colorScheme = resolvedTheme;
};

export const readStoredThemePreference = (): ThemePreference => {
  if (typeof window === "undefined") {
    return defaultThemePreference;
  }

  const value = window.localStorage.getItem(themeStorageKey);
  return value === "DARK" ? "DARK" : defaultThemePreference;
};

export const persistThemePreference = (preference: ThemePreference) => {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.setItem(themeStorageKey, preference);
};
