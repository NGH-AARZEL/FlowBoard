import { Router } from "express";
import { asyncHandler } from "../lib/async-handler.js";
import { requireAuth } from "../middleware/auth.js";
import {
  createBillingPortalSessionForUser,
  createCheckoutSessionForUser,
  handleStripeWebhook,
  isBillingEnabled,
  syncLatestStripeSubscriptionForUser
} from "../services/billing.service.js";
import { getUserSubscriptionSnapshot } from "../services/subscription.service.js";

const billingRouter = Router();
const billingWebhookRouter = Router();

billingWebhookRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    await handleStripeWebhook(req.rawBody ?? "", req.headers["stripe-signature"] as string | undefined);
    res.status(200).json({ received: true });
  })
);

billingRouter.use(requireAuth);

billingRouter.get(
  "/status",
  asyncHandler(async (req, res) => {
    res.status(200).json({
      billingEnabled: isBillingEnabled(),
      subscription: await getUserSubscriptionSnapshot(req.user!.id)
    });
  })
);

billingRouter.post(
  "/checkout-session",
  asyncHandler(async (req, res) => {
    const url = await createCheckoutSessionForUser(req.user!.id);
    res.status(200).json({ url });
  })
);

billingRouter.post(
  "/portal-session",
  asyncHandler(async (req, res) => {
    const url = await createBillingPortalSessionForUser(req.user!.id);
    res.status(200).json({ url });
  })
);

billingRouter.post(
  "/sync",
  asyncHandler(async (req, res) => {
    const subscription = await syncLatestStripeSubscriptionForUser(req.user!.id);
    res.status(200).json({ subscription });
  })
);

export { billingRouter, billingWebhookRouter };
