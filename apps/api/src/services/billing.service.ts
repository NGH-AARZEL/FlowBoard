import crypto from "node:crypto";
import { SubscriptionPlan, SubscriptionStatus } from "@prisma/client";
import { env } from "../config/env.js";
import { ApiError } from "../lib/api-error.js";
import { prisma } from "../prisma.js";
import { getUserSubscriptionSnapshot } from "./subscription.service.js";

const stripeApiBaseUrl = "https://api.stripe.com/v1";
const stripeWebhookToleranceSeconds = 300;

interface StripeCheckoutSession {
  id: string;
  url: string | null;
  customer: string | null;
  subscription: string | null;
  client_reference_id?: string | null;
  metadata?: Record<string, string>;
}

interface StripePortalSession {
  url: string;
}

interface StripeSubscription {
  id: string;
  customer: string;
  status: string;
  current_period_end: number | null;
  cancel_at_period_end: boolean;
  metadata?: Record<string, string>;
}

interface StripeListResponse<T> {
  data: T[];
}

interface StripeWebhookEvent<T> {
  type: string;
  data: {
    object: T;
  };
}

const isStripeConfigReady = (): boolean => Boolean(env.stripeSecretKey && env.stripeProPriceId);

const ensureStripeBillingConfigured = (): void => {
  if (!isStripeConfigReady()) {
    throw new ApiError(503, "Stripe billing is not configured on server.");
  }
};

const ensureStripeWebhookConfigured = (): void => {
  if (!env.stripeSecretKey || !env.stripeWebhookSecret) {
    throw new ApiError(503, "Stripe webhook is not configured on server.");
  }
};

const parseStripeErrorMessage = (payload: unknown): string | null => {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "error" in payload &&
    typeof (payload as { error?: { message?: unknown } }).error?.message === "string"
  ) {
    return (payload as { error: { message: string } }).error.message;
  }

  return null;
};

const stripeRequest = async <T>(
  path: string,
  options?: {
    method?: "GET" | "POST";
    body?: URLSearchParams;
  }
): Promise<T> => {
  ensureStripeBillingConfigured();

  const response = await fetch(`${stripeApiBaseUrl}${path}`, {
    method: options?.method ?? "GET",
    headers: {
      Authorization: `Bearer ${env.stripeSecretKey}`,
      ...(options?.body ? { "Content-Type": "application/x-www-form-urlencoded" } : {})
    },
    body: options?.body?.toString()
  });

  const payload = (await response.json().catch(() => null)) as T | { error?: { message?: string } } | null;

  if (!response.ok) {
    throw new ApiError(
      502,
      parseStripeErrorMessage(payload) ?? "Stripe request failed."
    );
  }

  return payload as T;
};

const mapStripeSubscriptionStatus = (status: string): SubscriptionStatus => {
  switch (status) {
    case "trialing":
      return SubscriptionStatus.TRIALING;
    case "active":
      return SubscriptionStatus.ACTIVE;
    case "past_due":
    case "unpaid":
      return SubscriptionStatus.PAST_DUE;
    case "canceled":
      return SubscriptionStatus.CANCELED;
    default:
      return SubscriptionStatus.INACTIVE;
  }
};

const resolveLocalPlan = (status: SubscriptionStatus): SubscriptionPlan => {
  switch (status) {
    case SubscriptionStatus.ACTIVE:
    case SubscriptionStatus.TRIALING:
    case SubscriptionStatus.PAST_DUE:
      return SubscriptionPlan.PRO;
    default:
      return SubscriptionPlan.FREE;
  }
};

const createStripeCustomerForUser = async (user: { id: string; email: string; name: string }): Promise<string> => {
  const body = new URLSearchParams();
  body.set("email", user.email);
  body.set("name", user.name);
  body.set("metadata[userId]", user.id);

  const customer = await stripeRequest<{ id: string }>("/customers", {
    method: "POST",
    body
  });

  await prisma.user.update({
    where: { id: user.id },
    data: {
      stripeCustomerId: customer.id
    }
  });

  return customer.id;
};

const ensureStripeCustomerIdForUser = async (user: {
  id: string;
  email: string;
  name: string;
  stripeCustomerId: string | null;
}): Promise<string> => {
  if (user.stripeCustomerId) {
    return user.stripeCustomerId;
  }

  return createStripeCustomerForUser(user);
};

const findLocalUserIdForStripeResource = async (params: {
  explicitUserId?: string | null;
  customerId?: string | null;
  subscriptionId?: string | null;
}): Promise<string | null> => {
  if (params.explicitUserId) {
    const byId = await prisma.user.findUnique({
      where: { id: params.explicitUserId },
      select: { id: true }
    });

    if (byId) {
      return byId.id;
    }
  }

  if (params.subscriptionId) {
    const bySubscription = await prisma.user.findUnique({
      where: { stripeSubscriptionId: params.subscriptionId },
      select: { id: true }
    });

    if (bySubscription) {
      return bySubscription.id;
    }
  }

  if (params.customerId) {
    const byCustomer = await prisma.user.findUnique({
      where: { stripeCustomerId: params.customerId },
      select: { id: true }
    });

    if (byCustomer) {
      return byCustomer.id;
    }
  }

  return null;
};

const applyStripeSubscriptionToUser = async (
  subscription: StripeSubscription,
  explicitUserId?: string | null
): Promise<boolean> => {
  const userId = await findLocalUserIdForStripeResource({
    explicitUserId,
    customerId: subscription.customer,
    subscriptionId: subscription.id
  });

  if (!userId) {
    return false;
  }

  const localStatus = mapStripeSubscriptionStatus(subscription.status);
  const localPlan = resolveLocalPlan(localStatus);
  const currentPeriodEnd =
    subscription.current_period_end !== null
      ? new Date(subscription.current_period_end * 1000)
      : null;

  await prisma.user.update({
    where: { id: userId },
    data: {
      subscriptionPlan: localPlan,
      subscriptionStatus: localStatus,
      subscriptionCurrentPeriodEnd: currentPeriodEnd,
      subscriptionCancelAtPeriodEnd: subscription.cancel_at_period_end,
      stripeCustomerId: subscription.customer,
      stripeSubscriptionId: localPlan === SubscriptionPlan.PRO ? subscription.id : null
    }
  });

  return true;
};

const downgradeUserSubscription = async (userId: string, customerId?: string | null): Promise<void> => {
  await prisma.user.update({
    where: { id: userId },
    data: {
      subscriptionPlan: SubscriptionPlan.FREE,
      subscriptionStatus: SubscriptionStatus.INACTIVE,
      subscriptionCurrentPeriodEnd: null,
      subscriptionCancelAtPeriodEnd: false,
      stripeCustomerId: customerId ?? undefined,
      stripeSubscriptionId: null
    }
  });
};

const verifyStripeWebhookSignature = (rawBody: string, signatureHeader?: string): void => {
  ensureStripeWebhookConfigured();

  if (!signatureHeader) {
    throw new ApiError(400, "Missing Stripe signature.");
  }

  const parts = signatureHeader.split(",").map((entry) => entry.trim());
  const timestamp = parts.find((entry) => entry.startsWith("t="))?.slice(2);
  const signatures = parts
    .filter((entry) => entry.startsWith("v1="))
    .map((entry) => entry.slice(3))
    .filter(Boolean);

  if (!timestamp || signatures.length === 0) {
    throw new ApiError(400, "Malformed Stripe signature.");
  }

  const timestampSeconds = Number(timestamp);
  if (!Number.isFinite(timestampSeconds)) {
    throw new ApiError(400, "Invalid Stripe signature timestamp.");
  }

  const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - timestampSeconds);
  if (ageSeconds > stripeWebhookToleranceSeconds) {
    throw new ApiError(400, "Expired Stripe signature.");
  }

  const expected = crypto
    .createHmac("sha256", env.stripeWebhookSecret as string)
    .update(`${timestamp}.${rawBody}`, "utf8")
    .digest("hex");

  const isValid = signatures.some((signature) => {
    const expectedBuffer = Buffer.from(expected);
    const actualBuffer = Buffer.from(signature);
    if (expectedBuffer.length !== actualBuffer.length) {
      return false;
    }

    return crypto.timingSafeEqual(expectedBuffer, actualBuffer);
  });

  if (!isValid) {
    throw new ApiError(400, "Invalid Stripe signature.");
  }
};

export const isBillingEnabled = (): boolean => isStripeConfigReady();

export const createCheckoutSessionForUser = async (userId: string): Promise<string> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      stripeCustomerId: true,
      subscriptionPlan: true,
      subscriptionStatus: true,
      subscriptionCurrentPeriodEnd: true
    }
  });

  if (!user) {
    throw new ApiError(404, "User not found.");
  }

  const alreadyActive =
    user.subscriptionPlan === SubscriptionPlan.PRO &&
    (user.subscriptionStatus === SubscriptionStatus.ACTIVE ||
      user.subscriptionStatus === SubscriptionStatus.TRIALING) &&
    (user.subscriptionCurrentPeriodEnd === null ||
      user.subscriptionCurrentPeriodEnd.getTime() > Date.now());

  if (alreadyActive) {
    throw new ApiError(409, "Votre abonnement Pro est deja actif.");
  }

  const customerId = await ensureStripeCustomerIdForUser(user);
  const body = new URLSearchParams();
  body.set("mode", "subscription");
  body.set("customer", customerId);
  body.set("success_url", `${env.webOrigin}/pricing?checkout=success`);
  body.set("cancel_url", `${env.webOrigin}/pricing?checkout=canceled`);
  body.set("allow_promotion_codes", "true");
  body.set("client_reference_id", user.id);
  body.set("metadata[userId]", user.id);
  body.set("subscription_data[metadata][userId]", user.id);
  body.set("line_items[0][price]", env.stripeProPriceId as string);
  body.set("line_items[0][quantity]", "1");

  const session = await stripeRequest<StripeCheckoutSession>("/checkout/sessions", {
    method: "POST",
    body
  });

  if (!session.url) {
    throw new ApiError(502, "Stripe checkout session did not return a URL.");
  }

  if (session.subscription) {
    await prisma.user.update({
      where: { id: user.id },
      data: {
        stripeSubscriptionId: session.subscription
      }
    });
  }

  return session.url;
};

export const createBillingPortalSessionForUser = async (userId: string): Promise<string> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      stripeCustomerId: true
    }
  });

  if (!user) {
    throw new ApiError(404, "User not found.");
  }

  if (!user.stripeCustomerId) {
    throw new ApiError(400, "Aucun client Stripe lie a ce compte.");
  }

  const body = new URLSearchParams();
  body.set("customer", user.stripeCustomerId);
  body.set("return_url", `${env.webOrigin}/boards`);

  const session = await stripeRequest<StripePortalSession>("/billing_portal/sessions", {
    method: "POST",
    body
  });

  return session.url;
};

export const syncStripeSubscriptionById = async (
  subscriptionId: string,
  explicitUserId?: string | null
): Promise<boolean> => {
  const subscription = await stripeRequest<StripeSubscription>(
    `/subscriptions/${encodeURIComponent(subscriptionId)}`
  );

  return applyStripeSubscriptionToUser(subscription, explicitUserId);
};

export const syncLatestStripeSubscriptionForUser = async (userId: string) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      stripeCustomerId: true,
      stripeSubscriptionId: true
    }
  });

  if (!user) {
    throw new ApiError(404, "User not found.");
  }

  if (user.stripeSubscriptionId) {
    try {
      await syncStripeSubscriptionById(user.stripeSubscriptionId, user.id);
      return getUserSubscriptionSnapshot(user.id);
    } catch (error) {
      if (!user.stripeCustomerId) {
        throw error;
      }
    }
  }

  if (!user.stripeCustomerId) {
    throw new ApiError(400, "Aucun abonnement Stripe connu pour ce compte.");
  }

  const subscriptions = await stripeRequest<StripeListResponse<StripeSubscription>>(
    `/subscriptions?customer=${encodeURIComponent(user.stripeCustomerId)}&status=all&limit=1`
  );

  const latestSubscription = subscriptions.data[0];
  if (!latestSubscription) {
    await downgradeUserSubscription(user.id, user.stripeCustomerId);
    return getUserSubscriptionSnapshot(user.id);
  }

  await applyStripeSubscriptionToUser(latestSubscription, user.id);
  return getUserSubscriptionSnapshot(user.id);
};

export const handleStripeWebhook = async (
  rawBody: string,
  signatureHeader?: string
): Promise<void> => {
  verifyStripeWebhookSignature(rawBody, signatureHeader);

  const event = JSON.parse(rawBody) as
    | StripeWebhookEvent<StripeCheckoutSession>
    | StripeWebhookEvent<StripeSubscription>;

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as StripeCheckoutSession;
      const userId = session.client_reference_id ?? session.metadata?.userId ?? null;

      if (userId) {
        await prisma.user.update({
          where: { id: userId },
          data: {
            stripeCustomerId: session.customer ?? undefined,
            stripeSubscriptionId: session.subscription ?? undefined
          }
        });
      }

      if (session.subscription) {
        await syncStripeSubscriptionById(session.subscription, userId);
      }

      break;
    }

    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const subscription = event.data.object as StripeSubscription;
      const explicitUserId = subscription.metadata?.userId ?? null;
      const linked = await applyStripeSubscriptionToUser(subscription, explicitUserId);

      if (!linked && explicitUserId) {
        await downgradeUserSubscription(explicitUserId, subscription.customer);
      }

      break;
    }

    default:
      break;
  }
};
