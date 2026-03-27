import type { Subscription } from "./types";
import { apiClient } from "./api-client";

export const billingApi = {
  createCheckoutSession: () => apiClient.post<{ url: string }>("/billing/checkout-session"),
  createPortalSession: () => apiClient.post<{ url: string }>("/billing/portal-session"),
  sync: () => apiClient.post<{ subscription: Subscription }>("/billing/sync"),
  status: () => apiClient.get<{ billingEnabled: boolean; subscription: Subscription }>("/billing/status")
};
