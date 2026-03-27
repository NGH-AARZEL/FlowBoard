import { apiClient } from "./api-client";
import type { ThemePreference, User } from "./types";

export const authApi = {
  register: (input: { name: string; email: string; password: string }) =>
    apiClient.post<{ message: string }>("/auth/register", input),
  login: (input: { email: string; password: string }) => apiClient.post<{ user: User }>("/auth/login", input),
  verifyEmail: (input: { token: string }) => apiClient.post<{ user: User }>("/auth/verify-email", input),
  resendVerification: (input: { email: string }) =>
    apiClient.post<{ message: string }>("/auth/resend-verification", input),
  me: () => apiClient.get<{ user: User }>("/auth/me"),
  updateProfile: (input: {
    name?: string;
    avatarUrl?: string | null;
    themePreference?: ThemePreference;
  }) =>
    apiClient.patch<{ user: User }>("/auth/me", input),
  logout: () => apiClient.post<void>("/auth/logout")
};
