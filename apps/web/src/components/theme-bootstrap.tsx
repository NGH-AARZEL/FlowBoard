"use client";

import { useEffect } from "react";
import { useAuthStore } from "@/store/auth.store";
import { useThemeStore } from "@/store/theme.store";

export function ThemeBootstrap() {
  const { user, initialized: authInitialized } = useAuthStore();
  const themeInitialized = useThemeStore((state) => state.initialized);
  const initTheme = useThemeStore((state) => state.init);
  const preference = useThemeStore((state) => state.preference);
  const setPreference = useThemeStore((state) => state.setPreference);

  useEffect(() => {
    initTheme();
  }, [initTheme]);

  useEffect(() => {
    if (!themeInitialized || !authInitialized || !user?.themePreference) {
      return;
    }

    if (user.themePreference !== preference) {
      setPreference(user.themePreference);
    }
  }, [authInitialized, preference, setPreference, themeInitialized, user?.themePreference]);

  return null;
}
