"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  CreditCard,
  LifeBuoy,
  Mail
} from "lucide-react";
import { CloudShell } from "@/components/cloud-shell";
import { ProtectedView } from "@/components/protected-view";
import { useAuthStore } from "@/store/auth.store";

type FaqCategory = "all" | "billing" | "github" | "workspaces" | "account";

interface FaqItem {
  id: string;
  category: Exclude<FaqCategory, "all">;
  question: string;
  answer: string;
}

const faqItems: FaqItem[] = [
  {
    id: "faq-billing-github",
    category: "billing",
    question: "Comment activer GitHub apres paiement ?",
    answer:
      "Apres retour Stripe, la page Abonnements synchronise ton statut. L'option GitHub apparait ensuite sur la creation et les reglages des boards."
  },
  {
    id: "faq-billing-due",
    category: "billing",
    question: "Que se passe-t-il si mon paiement est en retard ?",
    answer:
      "Le statut passe en PAST_DUE. Les fonctions premium restent bloquees jusqu'a regularisation depuis le portail de facturation."
  },
  {
    id: "faq-billing-plan",
    category: "billing",
    question: "Puis-je changer de plan a tout moment ?",
    answer:
      "Oui. Le portail d'abonnement permet de passer sur Pro, de gerer le renouvellement ou d'arreter le plan actif."
  },
  {
    id: "faq-github-team",
    category: "github",
    question: "Le plan Team est-il disponible en self-service ?",
    answer:
      "Le plan Team est pense pour les structures multi-projets. Pour l'activer, passe par l'equipe support afin de finaliser le cadrage et le deploiement."
  },
  {
    id: "faq-workspaces-limit",
    category: "workspaces",
    question: "Combien d'espaces de travail puis-je creer ?",
    answer:
      "Le plan Free est limite a 5 espaces, le plan Pro a 10, et le plan Team n'a pas de plafond."
  },
  {
    id: "faq-workspaces-boards",
    category: "workspaces",
    question: "Quelle est la difference entre un espace de travail et un tableau ?",
    answer:
      "L'espace de travail sert a organiser plusieurs tableaux, les membres et le contexte. Le tableau sert a gerer les listes, les cartes et l'execution du projet."
  },
  {
    id: "faq-account-avatar",
    category: "account",
    question: "Ou modifier ma photo et mon profil ?",
    answer:
      "Clique sur ton avatar en haut a droite puis ouvre Gerer mon profil. Tu peux y modifier ton nom et l'URL de ton avatar."
  },
  {
    id: "faq-account-background",
    category: "account",
    question: "Comment changer le fond d'un tableau ?",
    answer:
      "Ouvre le tableau, puis le menu de reglages du board. Tu peux choisir un preset ou coller une URL d'image de fond."
  }
];

const categoryLabels: Record<FaqCategory, string> = {
  all: "Tout",
  billing: "Facturation",
  github: "GitHub",
  workspaces: "Espaces",
  account: "Compte"
};

export default function FaqPage() {
  const { user } = useAuthStore();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<FaqCategory>("all");
  const [openFaqId, setOpenFaqId] = useState<string | null>(faqItems[0]?.id ?? null);

  const filteredFaqItems = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();

    return faqItems.filter((item) => {
      const matchesCategory = category === "all" || item.category === category;
      const matchesQuery =
        normalizedQuery.length === 0 ||
        item.question.toLowerCase().includes(normalizedQuery) ||
        item.answer.toLowerCase().includes(normalizedQuery);

      return matchesCategory && matchesQuery;
    });
  }, [category, query]);

  return (
    <ProtectedView>
      <CloudShell
        onSearchChange={setQuery}
        searchPlaceholder="Rechercher dans la FAQ"
        searchValue={query}
        subtitle="Aide rapide sur les abonnements, les espaces et le compte"
        title="FAQ"
        userName={user?.name}
      >
        <div className="w-full space-y-5">
          <header className="management-hero p-5 text-slate-900 md:p-7">
            <div className="relative z-10 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
              <div>
                <Link
                  className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.2em] text-slate-600 transition hover:text-slate-900"
                  href="/boards"
                >
                  <ArrowLeft size={14} /> Retour boards
                </Link>
                <p className="badge-pill mt-3">
                  <CircleHelp size={13} /> Support
                </p>
                <h1 className="mt-3 text-3xl font-bold md:text-4xl">Questions frequentes</h1>
                <p className="mt-2 max-w-3xl text-sm muted-copy">
                  Retrouve les reponses rapides sur la facturation, GitHub, les espaces de travail et ton profil.
                </p>
              </div>

              <div className="grid gap-2 sm:min-w-72">
                <Link
                  className="primary-btn inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm"
                  href="/pricing"
                >
                  <CreditCard size={15} /> Voir les abonnements
                </Link>
                <a
                  className="secondary-btn inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm"
                  href="mailto:flowboard@darasuum.fr?subject=Support%20FlowBoard"
                >
                  <Mail size={15} /> Contacter le support
                </a>
              </div>
            </div>
          </header>

          <section className="management-section p-5 md:p-6">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <p className="section-caption">Base de connaissances</p>
                <h2 className="section-title mt-1">Trouver une reponse</h2>
                <p className="section-subtitle">
                  Filtre par categorie ou recherche directement dans les questions.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {(Object.keys(categoryLabels) as FaqCategory[]).map((entry) => {
                  const isActive = category === entry;

                  return (
                    <button
                      className={`rounded-full border px-3 py-2 text-sm font-medium transition ${
                        isActive
                          ? "border-sky-200 bg-sky-50 text-sky-700"
                          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
                      }`}
                      key={entry}
                      onClick={() => setCategory(entry)}
                      type="button"
                    >
                      {categoryLabels[entry]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-5 grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_20rem]">
              <div className="space-y-2">
                {filteredFaqItems.map((item) => {
                  const isOpen = openFaqId === item.id;

                  return (
                    <div className="surface-muted overflow-hidden rounded-2xl" key={item.id}>
                      <button
                        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-semibold text-slate-800"
                        onClick={() => setOpenFaqId((value) => (value === item.id ? null : item.id))}
                        type="button"
                      >
                        <span>{item.question}</span>
                        {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                      </button>
                      {isOpen ? (
                        <p className="border-t border-slate-200 px-4 py-3 text-sm leading-6 text-slate-600">
                          {item.answer}
                        </p>
                      ) : null}
                    </div>
                  );
                })}

                {filteredFaqItems.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-5 text-sm text-slate-600">
                    Aucun resultat pour cette recherche.
                  </div>
                ) : null}
              </div>

              <aside className="space-y-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                    Categories
                  </p>
                  <div className="mt-3 grid gap-2">
                    <div className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">
                      Facturation et plans
                    </div>
                    <div className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">
                      GitHub et integrations
                    </div>
                    <div className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">
                      Espaces de travail
                    </div>
                    <div className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">
                      Profil et personnalisation
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                    Besoin d&apos;aide
                  </p>
                  <div className="mt-3 rounded-2xl bg-slate-50 p-4">
                    <p className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <LifeBuoy size={16} /> Support FlowBoard
                    </p>
                    <p className="mt-2 text-sm text-slate-600">
                      Si la FAQ ne suffit pas, utilise la page Abonnements ou contacte directement le support.
                    </p>
                    <div className="mt-4 grid gap-2">
                      <Link className="secondary-btn px-3 py-2 text-sm" href="/pricing">
                        Ouvrir les abonnements
                      </Link>
                      <a
                        className="secondary-btn inline-flex items-center justify-center gap-2 px-3 py-2 text-sm"
                        href="mailto:flowboard@darasuum.fr?subject=Support%20FlowBoard"
                      >
                        <Mail size={14} /> Envoyer un email
                      </a>
                    </div>
                  </div>
                </div>
              </aside>
            </div>
          </section>
        </div>
      </CloudShell>
    </ProtectedView>
  );
}
