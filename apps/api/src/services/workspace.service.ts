import { SubscriptionPlan } from "@prisma/client";
import { ApiError } from "../lib/api-error.js";
import { prisma } from "../prisma.js";

export interface WorkspaceQuotaSnapshot {
  plan: SubscriptionPlan;
  limit: number | null;
  used: number;
  remaining: number | null;
  isUnlimited: boolean;
}

const workspacePlanLimits: Record<SubscriptionPlan, number | null> = {
  FREE: 5,
  PRO: 10,
  TEAM: null
};

export const getWorkspaceLimitForPlan = (plan: SubscriptionPlan): number | null => {
  return workspacePlanLimits[plan];
};

export const buildWorkspaceQuotaSnapshot = (input: {
  plan: SubscriptionPlan;
  used: number;
}): WorkspaceQuotaSnapshot => {
  const limit = getWorkspaceLimitForPlan(input.plan);

  return {
    plan: input.plan,
    limit,
    used: input.used,
    remaining: limit === null ? null : Math.max(limit - input.used, 0),
    isUnlimited: limit === null
  };
};

export const ensureDefaultWorkspaceForUser = async (user: {
  id: string;
  name: string;
}) => {
  const existingWorkspace = await prisma.workspace.findFirst({
    where: { ownerId: user.id },
    orderBy: { createdAt: "asc" }
  });

  if (existingWorkspace) {
    return existingWorkspace;
  }

  return prisma.workspace.create({
    data: {
      ownerId: user.id,
      name: user.name.trim(),
      description: `Espace principal de ${user.name}.`
    }
  });
};

export const getWorkspaceQuotaForUser = async (
  user: {
    id: string;
    subscriptionPlan: SubscriptionPlan;
  },
  options?: { ensuredWorkspace?: boolean }
): Promise<WorkspaceQuotaSnapshot> => {
  const workspaceCount = await prisma.workspace.count({
    where: { ownerId: user.id }
  });

  const used = options?.ensuredWorkspace && workspaceCount === 0 ? 1 : workspaceCount;

  return buildWorkspaceQuotaSnapshot({
    plan: user.subscriptionPlan,
    used
  });
};

export const requireWorkspaceCreationSlot = async (user: {
  id: string;
  subscriptionPlan: SubscriptionPlan;
}) => {
  const quota = await getWorkspaceQuotaForUser(user);

  if (quota.limit !== null && quota.used >= quota.limit) {
    throw new ApiError(
      403,
      `Limite atteinte: votre plan ${quota.plan} autorise ${quota.limit} espace(s) de travail maximum.`
    );
  }

  return quota;
};

export const requireOwnedWorkspace = async (workspaceId: string, userId: string) => {
  const workspace = await prisma.workspace.findFirst({
    where: {
      id: workspaceId,
      ownerId: userId
    }
  });

  if (!workspace) {
    throw new ApiError(404, "Workspace introuvable.");
  }

  return workspace;
};
