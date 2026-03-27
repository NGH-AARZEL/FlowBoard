"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, MailWarning } from "lucide-react";
import { authApi } from "@/lib/auth-api";
import { useAuthStore } from "@/store/auth.store";

export default function VerifyEmailPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setUser } = useAuthStore();
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [message, setMessage] = useState("Verification en cours...");

  useEffect(() => {
    const token = searchParams.get("token");
    if (!token) {
      setStatus("error");
      setMessage("Lien invalide: token manquant.");
      return;
    }

    let cancelled = false;

    const run = async () => {
      try {
        const response = await authApi.verifyEmail({ token });
        if (cancelled) {
          return;
        }

        setUser(response.user);
        setStatus("success");
        setMessage("Email verifie. Redirection vers tes boards...");
        setTimeout(() => router.replace("/boards"), 900);
      } catch (error) {
        if (cancelled) {
          return;
        }
        setStatus("error");
        setMessage(error instanceof Error ? error.message : "Impossible de verifier cet email.");
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [router, searchParams, setUser]);

  return (
    <main className="relative z-10 grid min-h-screen place-items-center px-4 py-10">
      <section className="glass-panel w-full max-w-md rounded-[1.4rem] p-6 text-center">
        {status === "loading" ? <Loader2 className="mx-auto mb-3 animate-spin text-slate-600" size={28} /> : null}
        {status === "success" ? <CheckCircle2 className="mx-auto mb-3 text-emerald-600" size={28} /> : null}
        {status === "error" ? <MailWarning className="mx-auto mb-3 text-rose-600" size={28} /> : null}

        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Verification email</p>
        <p className="mt-2 text-sm muted-copy">{message}</p>

        {status === "error" ? (
          <div className="mt-4 flex flex-col gap-2">
            <Link className="primary-btn px-4 py-2 text-sm" href="/login">
              Retour connexion
            </Link>
            <Link className="secondary-btn px-4 py-2 text-sm" href="/register">
              Creer un compte
            </Link>
          </div>
        ) : null}
      </section>
    </main>
  );
}

