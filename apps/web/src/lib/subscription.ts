import type { Subscription, WorkspaceQuota } from "@/lib/types";

export const getPlanLabel = (plan?: Subscription["plan"] | WorkspaceQuota["plan"] | null) => {
  switch (plan) {
    case "PRO":
      return "Pro";
    case "TEAM":
      return "Team";
    case "FREE":
    default:
      return "Free";
  }
};

export const getWorkspaceLimitLabel = (plan?: Subscription["plan"] | WorkspaceQuota["plan"] | null) => {
  switch (plan) {
    case "PRO":
      return "10 espaces";
    case "TEAM":
      return "Illimite";
    case "FREE":
    default:
      return "5 espaces";
  }
};
