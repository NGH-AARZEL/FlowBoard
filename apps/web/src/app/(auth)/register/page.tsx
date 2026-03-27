"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { ArrowRight, Github, Rocket } from "lucide-react";
import { authApi } from "@/lib/auth-api";
import { useAuthStore } from "@/store/auth.store";

export default function RegisterPage() {
  const router = useRouter();
  const { user, initialized, init } = useAuthStore();
  const [name, setName] = useState("Alex Demo");
  const [email, setEmail] = useState("alex@demo.com");
  const [password, setPassword] = useState("Demo1234!");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const githubAuthUrl = `${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000"}/api/v1/auth/github/start?redirectTo=/boards`;

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    if (initialized && user) {
      router.replace("/boards");
    }
  }, [initialized, router, user]);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      await authApi.register({ name, email, password });
      setInfo("Compte cree. Verifie ton email pour activer la connexion.");
      setTimeout(() => {
        router.replace(`/login?email=${encodeURIComponent(email)}`);
      }, 800);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Inscription impossible");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="relative z-10 grid min-h-screen place-items-center overflow-hidden px-4 py-10">
      <div className="glass-panel relative grid w-full max-w-5xl overflow-hidden rounded-[1.8rem] md:grid-cols-[0.95fr_1fr]">
        <section className="surface-muted hidden border-r border-slate-200/80 p-8 md:block">
          <p className="badge-pill">
            <Rocket size={14} /> Nouveau compte
          </p>
          <h1 className="mt-6 text-4xl font-bold leading-tight text-slate-950">
            Cree ton espace de travail en quelques minutes.
          </h1>
          <p className="mt-4 max-w-sm text-sm text-slate-600">
            Mets en place un board simple pour suivre tes projets, tes membres et tes prochaines livraisons.
          </p>

          <div className="mt-10 rounded-3xl border border-slate-200 bg-white p-5">
            <p className="text-xs uppercase tracking-[0.16em] text-slate-500">Inclus par defaut</p>
            <ul className="mt-3 space-y-2 text-sm text-slate-700">
              <li>Boards prives et invites equipe</li>
              <li>Recherche instantanee et filtres membre ou label</li>
              <li>Historique d activite et notifications</li>
            </ul>
          </div>
        </section>

        <section className="p-6 sm:p-8 md:p-10">
          <p className="text-xs uppercase tracking-[0.16em] text-slate-500">Inscription</p>
          <h2 className="mt-2 text-3xl font-bold text-gradient">Demarre en 60 secondes</h2>
          <p className="mt-2 text-sm muted-copy">Creer un compte pour commencer ton premier board.</p>

          <form className="mt-7 space-y-4" onSubmit={onSubmit}>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">Nom</span>
              <input className="soft-input" onChange={(event) => setName(event.target.value)} placeholder="Ton nom" required value={name} />
            </label>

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
                placeholder="8 caracteres minimum"
                required
                type="password"
                value={password}
              />
            </label>

            {error ? <p className="text-sm font-medium text-rose-600">{error}</p> : null}
            {info ? <p className="text-sm font-medium text-emerald-700">{info}</p> : null}

            <button className="primary-btn inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 text-sm" disabled={loading} type="submit">
              {loading ? "Creation..." : "Creer mon compte"}
              <ArrowRight size={15} />
            </button>

            <a className="secondary-btn inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 text-sm" href={githubAuthUrl}>
              <Github size={15} />
              S&apos;inscrire avec GitHub
            </a>
          </form>

          <p className="mt-6 text-sm text-slate-600">
            Deja inscrit ?{" "}
            <Link className="font-semibold text-sky-700 transition hover:text-sky-900" href="/login">
              Connexion
            </Link>
          </p>
        </section>
      </div>
    </main>
  );
}
