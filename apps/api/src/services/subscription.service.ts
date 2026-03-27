import { SubscriptionPlan, SubscriptionStatus } from "@prisma/client";
import { ApiError } from "../lib/api-error.js";
import { prisma } from "../prisma.js";

const githubEligibleStatuses = new Set<SubscriptionStatus>([
  SubscriptionStatus.ACTIVE,
  SubscriptionStatus.TRIALING
]);

export interface SubscriptionSnapshot {
  plan: SubscriptionPlan;
  status: SubscriptionStatus;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  hasGithubAccess: boolean;
}

export const hasGithubSubscriptionAccess = (subscription: {
  subscriptionPlan: SubscriptionPlan;
  subscriptionStatus: SubscriptionStatus;
  subscriptionCurrentPeriodEnd: Date | null;
}): boolean => {
  if (
    subscription.subscriptionPlan !== SubscriptionPlan.PRO &&
    subscription.subscriptionPlan !== SubscriptionPlan.TEAM
  ) {
    return false;
  }

  if (!githubEligibleStatuses.has(subscription.subscriptionStatus)) {
    return false;
  }

  return (
    subscription.subscriptionCurrentPeriodEnd === null ||
    subscription.subscriptionCurrentPeriodEnd.getTime() > Date.now()
  );
};

export const buildSubscriptionSnapshot = (subscription: {
  subscriptionPlan: SubscriptionPlan;
  subscriptionStatus: SubscriptionStatus;
  subscriptionCurrentPeriodEnd: Date | null;
  subscriptionCancelAtPeriodEnd: boolean;
}): SubscriptionSnapshot => ({
  plan: subscription.subscriptionPlan,
  status: subscription.subscriptionStatus,
  currentPeriodEnd: subscription.subscriptionCurrentPeriodEnd,
  cancelAtPeriodEnd: subscription.subscriptionCancelAtPeriodEnd,
  hasGithubAccess: hasGithubSubscriptionAccess(subscription)
});

export const getUserSubscriptionSnapshot = async (userId: string): Promise<SubscriptionSnapshot> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      subscriptionPlan: true,
      subscriptionStatus: true,
      subscriptionCurrentPeriodEnd: true,
      subscriptionCancelAtPeriodEnd: true
    }
  });

  if (!user) {
    throw new ApiError(404, "User not found.");
  }

  return buildSubscriptionSnapshot(user);
};

export const requireGithubSubscription = async (userId: string): Promise<SubscriptionSnapshot> => {
  const subscription = await getUserSubscriptionSnapshot(userId);

  if (!subscription.hasGithubAccess) {
    throw new ApiError(
      403,
      "Un abonnement Pro ou Team actif est requis pour la synchronisation GitHub."
    );
  }

  return subscription;
};
