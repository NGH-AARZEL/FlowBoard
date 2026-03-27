"use client";

import { Moon, SunMedium } from "lucide-react";
import { useState } from "react";
import { authApi } from "@/lib/auth-api";
import type { ThemePreference } from "@/lib/types";
import { useAuthStore } from "@/store/auth.store";
import { useThemeStore } from "@/store/theme.store";

export function ThemeToggle() {
  const { user, setUser } = useAuthStore();
  const preference = useThemeStore((state) => state.preference);
  const setPreference = useThemeStore((state) => state.setPreference);
  const [saving, setSaving] = useState(false);
  const isDark = preference === "DARK";

  const toggleTheme = async () => {
    const nextPreference: ThemePreference = isDark ? "LIGHT" : "DARK";
    setPreference(nextPreference);

    if (!user) {
      return;
    }

    setUser({
      ...user,
      themePreference: nextPreference
    });
    setSaving(true);
    try {
      const response = await authApi.updateProfile({
        themePreference: nextPreference
      });
      setUser(response.user);
    } catch {
      // Keep the local preference even if remote persistence fails.
    } finally {
      setSaving(false);
    }
  };

  return (
    <button
      aria-label={isDark ? "Passer en mode clair" : "Passer en mode sombre"}
      className="theme-toggle"
      disabled={saving}
      onClick={() => void toggleTheme()}
      type="button"
    >
      <span className="theme-toggle-track">
        <span className={`theme-toggle-thumb ${isDark ? "is-dark" : ""}`}>
          {isDark ? <Moon size={14} /> : <SunMedium size={14} />}
        </span>
      </span>
      <span className="hidden text-xs font-semibold text-slate-600 lg:inline">
        {isDark ? "Sombre" : "Clair"}
      </span>
    </button>
  );
}
