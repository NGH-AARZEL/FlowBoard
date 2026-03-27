"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { ArrowRight, Github, Sparkles } from "lucide-react";
import { authApi } from "@/lib/auth-api";
import { useAuthStore } from "@/store/auth.store";

export default function LoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, initialized, init, setUser } = useAuthStore();
  const [email, setEmail] = useState("owner@demo.com");
  const [password, setPassword] = useState("Demo1234!");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [resendInfo, setResendInfo] = useState<string | null>(null);
  const githubAuthUrl = `${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000"}/api/v1/auth/github/start?redirectTo=/boards`;

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    if (initialized && user) {
      router.replace("/boards");
    }
  }, [initialized, router, user]);

  useEffect(() => {
    const prefilledEmail = searchParams.get("email");
    if (prefilledEmail) {
      setEmail(prefilledEmail);
    }
  }, [searchParams]);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setResendInfo(null);
    try {
      const response = await authApi.login({ email, password });
      setUser(response.user);
      router.replace("/boards");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Connexion impossible");
    } finally {
      setLoading(false);
    }
  };

  const resendVerification = async () => {
    if (!email.trim()) {
      setError("Renseigne un email pour renvoyer la verification.");
      return;
    }

    setResending(true);
    setResendInfo(null);
    try {
      await authApi.resendVerification({ email });
      setResendInfo("Si le compte existe, un email de verification vient d'etre envoye.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Impossible d'envoyer l'email de verification.");
    } finally {
      setResending(false);
    }
  };

  return (
    <main className="relative z-10 grid min-h-screen place-items-center overflow-hidden px-4 py-10">
      <div className="glass-panel relative grid w-full max-w-5xl overflow-hidden rounded-[1.8rem] md:grid-cols-[0.95fr_1fr]">
        <section className="surface-muted hidden border-r border-slate-200/80 p-8 md:block">
          <p className="badge-pill">
            <Sparkles size={14} /> FlowBoard
          </p>
          <h1 className="mt-6 text-4xl font-bold leading-tight text-slate-950">
            Organise tes projets dans un espace clair.
          </h1>
          <p className="mt-4 max-w-sm text-sm text-slate-600">
            Retrouve tes boards, tes cartes et tes equipes dans une interface simple a prendre en main.
          </p>

          <div className="mt-10 grid gap-3">
            <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
              Boards collaboratifs pour suivre backlog et execution
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
              Recherche, filtres et glisser-deposer pour aller vite
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
              Activite recente, notifications et sync GitHub en option
            </div>
          </div>
        </section>

        <section className="p-6 sm:p-8 md:p-10">
          <p className="text-xs uppercase tracking-[0.16em] text-slate-500">Connexion</p>
          <h2 className="mt-2 text-3xl font-bold text-gradient">Bienvenue sur FlowBoard</h2>
          <p className="mt-2 text-sm muted-copy">Connecte-toi pour retrouver tes boards.</p>

          <form className="mt-7 space-y-4" onSubmit={onSubmit}>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">Email</span>
              <input
                className="soft-input"
                onChange={(event) => setEmail(event.target.value)}
                placeholder="ton@email.com"
                required
                type="email"
                value={email}
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">Mot de passe</span>
              <input
                className="soft-input"
                minLength={8}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Ton mot de passe"
                required
                type="password"
                value={password}
              />
            </label>

            {error ? <p className="text-sm font-medium text-rose-600">{error}</p> : null}
            {resendInfo ? <p className="text-sm font-medium text-emerald-700">{resendInfo}</p> : null}

            {error?.toLowerCase().includes("email not verified") ? (
              <button className="secondary-btn w-full px-4 py-2 text-sm" disabled={resending} onClick={() => void resendVerification()} type="button">
                {resending ? "Envoi..." : "Renvoyer l'email de verification"}
              </button>
            ) : null}

            <button className="primary-btn inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 text-sm" disabled={loading} type="submit">
              {loading ? "Connexion..." : "Se connecter"}
              <ArrowRight size={15} />
            </button>

            <a className="secondary-btn inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 text-sm" href={githubAuthUrl}>
              <Github size={15} />
              Continuer avec GitHub
            </a>
          </form>

          <p className="mt-6 text-sm text-slate-600">
            Pas encore de compte?{" "}
            <Link className="font-semibold text-sky-700 transition hover:text-sky-900" href="/register">
              Inscription
            </Link>
          </p>
        </section>
      </div>
    </main>
  );
}
