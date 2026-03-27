"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, CreditCard, RefreshCw, Users } from "lucide-react";
import { CloudShell } from "@/components/cloud-shell";
import { ProtectedView } from "@/components/protected-view";
import { authApi } from "@/lib/auth-api";
import { billingApi } from "@/lib/billing-api";
import type { Subscription } from "@/lib/types";
import { useAuthStore } from "@/store/auth.store";

type BusyAction = "checkout" | "portal" | "sync" | null;

type PlanId = "FREE" | "PRO" | "TEAM";

interface PlanCard {
  id: PlanId;
  eyebrow: string;
  name: string;
  price: string;
  hint: string;
  accentColor: string;
  features: string[];
}

const plans: PlanCard[] = [
  {
    id: "FREE",
    eyebrow: "Pour commencer",
    name: "Free",
    price: "0 EUR",
    hint: "/ mois",
    accentColor: "#8b9bb4",
    features: [
      "5 espaces de travail",
      "Kanban collaboratif",
      "Membres et permissions",
      "Notifications en temps reel"
    ]
  },
  {
    id: "PRO",
    eyebrow: "Pour les equipes produit",
    name: "Pro",
    price: "Plan payant",
    hint: "facturation Stripe",
    accentColor: "#1d9bf0",
    features: [
      "10 espaces de travail",
      "Sync GitHub complete",
      "Commentaires GitHub bidirectionnels",
      "Affectations GitHub automatiques",
      "Support prioritaire"
    ]
  },
  {
    id: "TEAM",
    eyebrow: "Pour les structures multi-projets",
    name: "Team",
    price: "Sur devis",
    hint: "deploiement accompagne",
    accentColor: "#f59e0b",
    features: [
      "Deploiement sur ton infrastructure",
      "Espaces de travail illimites",
      "Support SLA dedie",
      "Accompagnement a l'installation"
    ]
  }
];

const planStatusLabels: Record<Subscription["status"], string> = {
  INACTIVE: "Inactif",
  TRIALING: "Essai",
  ACTIVE: "Actif",
  PAST_DUE: "Paiement a regulariser",
  CANCELED: "Annule"
};

export default function PricingPage() {
  const searchParams = useSearchParams();
  const { user, setUser } = useAuthStore();
  const [subscription, setSubscription] = useState<Subscription | null>(user?.subscription ?? null);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [billingEnabled, setBillingEnabled] = useState(true);

  const checkoutState = searchParams.get("checkout");
  const viewMode = searchParams.get("mode");
  const showInactiveWarning = viewMode === "inactive";
  const hasGithubAccess = Boolean(subscription?.hasGithubAccess);
  const currentPlan = subscription?.plan ?? "FREE";
  const statusLabel = subscription ? planStatusLabels[subscription.status] : "Inconnu";
  const renewalDate = subscription?.currentPeriodEnd
    ? new Date(subscription.currentPeriodEnd).toLocaleDateString("fr-FR")
    : null;

  const currentPlanDescription = useMemo(() => {
    if (!subscription) {
      return "Chargement de l'abonnement...";
    }

    if (subscription.plan === "TEAM") {
      return hasGithubAccess
        ? "Plan Team actif avec accompagnement dedie."
        : "Plan Team detecte. Verifie l'etat de facturation pour reactiver les options premium.";
    }

    if (subscription.plan === "PRO") {
      return hasGithubAccess
        ? "Acces GitHub actif pour tes boards."
        : "Plan Pro detecte mais acces GitHub desactive (etat de paiement a verifier).";
    }

    return "Plan gratuit actif. Passe au Pro pour debloquer GitHub.";
  }, [hasGithubAccess, subscription]);

  useEffect(() => {
    setSubscription(user?.subscription ?? null);
  }, [user?.subscription]);

  const refreshSubscription = useCallback(
    async (options?: { showInfo?: boolean }) => {
      setBusy("sync");
      setError(null);
      try {
        const status = await billingApi.status();
        setBillingEnabled(status.billingEnabled);
        setSubscription(status.subscription);

        const me = await authApi.me();
        setUser(me.user);

        if (options?.showInfo) {
          setInfo("Etat d'abonnement synchronise.");
        }
      } catch (refreshError) {
        setError(refreshError instanceof Error ? refreshError.message : "Impossible de rafraichir l'abonnement.");
      } finally {
        setBusy(null);
      }
    },
    [setUser]
  );

  useEffect(() => {
    void refreshSubscription();
  }, [refreshSubscription]);

  useEffect(() => {
    if (checkoutState !== "success" && checkoutState !== "canceled") {
      return;
    }

    if (checkoutState === "canceled") {
      setInfo("Paiement annule. Aucun changement applique.");
      return;
    }

    void (async () => {
      setInfo(null);
      await refreshSubscription({ showInfo: true });
    })();
  }, [checkoutState, refreshSubscription]);

  const startCheckout = async () => {
    setBusy("checkout");
    setError(null);
    setInfo(null);
    try {
      const session = await billingApi.createCheckoutSession();
      window.location.href = session.url;
    } catch (checkoutError) {
      setError(checkoutError instanceof Error ? checkoutError.message : "Impossible d'ouvrir la page de paiement.");
      setBusy(null);
    }
  };

  const openPortal = async () => {
    setBusy("portal");
    setError(null);
    setInfo(null);
    try {
      const session = await billingApi.createPortalSession();
      window.location.href = session.url;
    } catch (portalError) {
      setError(portalError instanceof Error ? portalError.message : "Impossible d'ouvrir le portail d'abonnement.");
      setBusy(null);
    }
  };

  const openPlanManagement = async () => {
    await openPortal();
  };

  return (
    <ProtectedView>
      <CloudShell
        subtitle="Compare les plans et gere la facturation"
        title="Abonnements"
        userName={user?.name}
      >
        <div className="w-full space-y-5">
          <header className="management-hero p-5 text-slate-900 md:p-7">
            <div className="relative z-10 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
              <div>
                <Link className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.2em] text-slate-600 transition hover:text-slate-900" href="/boards">
                  <ArrowLeft size={14} /> Retour boards
                </Link>
                <p className="badge-pill mt-3">
                  <CreditCard size={13} /> Facturation
                </p>
                <h1 className="mt-3 text-3xl font-bold md:text-4xl">Choisis ton abonnement</h1>
                <p className="mt-2 max-w-3xl text-sm muted-copy">
                  Compare les plans, active Pro avec Stripe et gere ton abonnement depuis une interface plus simple.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <span className="badge-pill">Paiement securise Stripe</span>
                  <span className="badge-pill">Activation rapide</span>
                  <span className="badge-pill">Support equipe</span>
                </div>
              </div>

              <div className="surface-muted rounded-2xl px-4 py-3">
                <p className="text-xs uppercase tracking-[0.12em] text-slate-500">Plan actuel</p>
                <p className="mt-1 text-xl font-bold text-slate-900">{currentPlan}</p>
                <p className="mt-1 text-xs font-semibold text-slate-700">{statusLabel}</p>
                {renewalDate ? (
                  <p className="mt-1 text-xs text-slate-600">
                    Renouvellement: {renewalDate}
                    {subscription?.cancelAtPeriodEnd ? " (fin de periode)" : ""}
                  </p>
                ) : null}
              </div>
            </div>
          </header>

          <section className="management-section p-5 md:p-6">
            {showInactiveWarning ? (
              <p className="mb-3 rounded-xl bg-rose-100 px-3 py-2 text-sm font-semibold text-rose-700">
                Compte client inactif. Active un abonnement pour reouvrir l&apos;acces aux boards et aux integrations.
              </p>
            ) : null}
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div>
                <p className="section-caption">Cycle abonnement</p>
                <h2 className="section-title mt-1">Etat et actions</h2>
                <p className="section-subtitle">{currentPlanDescription}</p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  className="secondary-btn inline-flex items-center gap-2 px-3 py-2 text-sm"
                  disabled={busy !== null}
                  onClick={() => void refreshSubscription({ showInfo: true })}
                  type="button"
                >
                  <RefreshCw size={14} /> {busy === "sync" ? "Sync..." : "Rafraichir"}
                </button>
                <button
                  className="secondary-btn inline-flex items-center gap-2 px-3 py-2 text-sm"
                  disabled={busy !== null || !hasGithubAccess}
                  onClick={() => void openPlanManagement()}
                  type="button"
                >
                  <CreditCard size={14} />{" "}
                  {busy === "portal" ? "Ouverture..." : "Gerer abonnement"}
                </button>
              </div>
            </div>

            {billingEnabled ? null : (
              <p className="mt-3 rounded-xl bg-amber-100 px-3 py-2 text-sm font-medium text-amber-900">
                Billing Stripe non configure sur le serveur.
              </p>
            )}
            {info ? <p className="mt-3 rounded-xl bg-emerald-100 px-3 py-2 text-sm font-semibold text-emerald-800">{info}</p> : null}
            {error ? <p className="mt-3 rounded-xl bg-rose-100 px-3 py-2 text-sm font-semibold text-rose-700">{error}</p> : null}
          </section>

          <section className="grid gap-4 lg:grid-cols-3">
            {plans.map((plan) => {
              const isCurrent = currentPlan === plan.id;
              const isProCard = plan.id === "PRO";
              const isTeam = plan.id === "TEAM";
              const isFree = plan.id === "FREE";
              const hasPremiumPlan = currentPlan === "PRO" || currentPlan === "TEAM";

              return (
                <article
                  className={`pricing-plan-card ${isProCard ? "is-featured" : ""} ${isCurrent ? "is-current" : ""}`}
                  key={plan.id}
                  style={{ ["--plan-accent" as string]: plan.accentColor }}
                >
                  <div className="pricing-plan-head">
                    <span className="pricing-plan-eyebrow">{plan.eyebrow}</span>
                    {isCurrent ? (
                      <span className="pricing-plan-current">Plan actuel</span>
                    ) : null}
                  </div>

                  <h3 className="pricing-plan-name">{plan.name}</h3>
                  <p className="pricing-plan-price">
                    {plan.price} <span className="pricing-plan-hint">{plan.hint}</span>
                  </p>

                  <ul className="pricing-plan-features">
                    {plan.features.map((feature) => (
                      <li className="pricing-plan-feature" key={feature}>
                        <Check size={14} className="pricing-plan-feature-icon" />
                        {feature}
                      </li>
                    ))}
                  </ul>

                  <div className="mt-auto pt-6">
                    {isFree ? (
                      <button className="pricing-plan-button pricing-plan-button--ghost" disabled type="button">
                        {isCurrent ? "Plan actuel" : "Toujours disponible"}
                      </button>
                    ) : null}

                    {isProCard ? (
                      <button
                        className="pricing-plan-button pricing-plan-button--primary"
                        disabled={busy !== null || hasPremiumPlan || !billingEnabled}
                        onClick={() => void startCheckout()}
                        type="button"
                      >
                        {currentPlan === "PRO"
                          ? "Plan actuel"
                          : currentPlan === "TEAM"
                            ? "Plan Team actif"
                          : busy === "checkout"
                            ? "Redirection..."
                            : "Passer au plan Pro"}
                      </button>
                    ) : null}

                    {isTeam ? (
                      isCurrent ? (
                        <button className="pricing-plan-button pricing-plan-button--ghost" disabled type="button">
                          Plan actuel
                        </button>
                      ) : (
                        <Link
                          className="pricing-plan-button pricing-plan-button--ghost"
                          href="/faq"
                        >
                          <Users size={14} /> Contacter l&apos;equipe
                        </Link>
                      )
                    ) : null}
                  </div>
                </article>
              );
            })}
          </section>
        </div>
      </CloudShell>
    </ProtectedView>
  );
}
