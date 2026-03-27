"use client";

import { create } from "zustand";
import { authApi } from "@/lib/auth-api";
import type { User } from "@/lib/types";

interface AuthState {
  user: User | null;
  initialized: boolean;
  loading: boolean;
  init: () => Promise<void>;
  setUser: (user: User | null) => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  initialized: false,
  loading: false,
  init: async () => {
    if (get().initialized || get().loading) {
      return;
    }

    let safetyTimer: ReturnType<typeof setTimeout> | null = null;
    set({ loading: true });
    safetyTimer = setTimeout(() => {
      const state = get();
      if (state.loading && !state.initialized) {
        set({ user: null, initialized: true, loading: false });
      }
    }, 12_000);

    try {
      const response = await authApi.me();
      set({ user: response.user, initialized: true, loading: false });
    } catch {
      set({ user: null, initialized: true, loading: false });
    } finally {
      if (safetyTimer) {
        clearTimeout(safetyTimer);
      }
    }
  },
  setUser: (user) => set({ user })
}));
