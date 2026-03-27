"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { CreditCard, LogOut, Settings, UserRound, X } from "lucide-react";
import { authApi } from "@/lib/auth-api";
import { getPlanLabel } from "@/lib/subscription";
import { useAuthStore } from "@/store/auth.store";

const getInitials = (name?: string) => {
  if (!name) {
    return "FB";
  }

  const parts = name
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 2);

  if (parts.length === 0) {
    return "FB";
  }

  return parts.map((part) => part[0]?.toUpperCase() ?? "").join("");
};

export function ProfileMenu() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { user, setUser } = useAuthStore();
  const [open, setOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [name, setName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    setName(user?.name ?? "");
    setAvatarUrl(user?.avatarUrl ?? "");
  }, [user?.avatarUrl, user?.name]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const previewAvatarUrl = avatarUrl.trim() || user?.avatarUrl || "";
  const initials = useMemo(() => getInitials(name || user?.name), [name, user?.name]);

  const saveProfile = async () => {
    if (!name.trim()) {
      setError("Le nom est requis.");
      return;
    }

    setSaving(true);
    setError(null);
    setInfo(null);
    try {
      const response = await authApi.updateProfile({
        name: name.trim(),
        avatarUrl: avatarUrl.trim() || null
      });
      setUser(response.user);
      setInfo("Profil mis a jour.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Impossible de mettre a jour le profil.");
    } finally {
      setSaving(false);
    }
  };

  const logout = async () => {
    await authApi.logout();
    setUser(null);
    window.location.href = "/login";
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        className="overflow-hidden rounded-full border border-slate-200 transition hover:border-slate-300"
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        {user?.avatarUrl ? (
          <div
            aria-label={user.name}
            className="h-9 w-9 bg-cover bg-center"
            role="img"
            style={{ backgroundImage: `url("${user.avatarUrl}")` }}
          />
        ) : (
          <div className="grid h-9 w-9 place-items-center bg-amber-200 text-sm font-semibold text-amber-900">
            {getInitials(user?.name)}
          </div>
        )}
      </button>

      {open ? (
        <div className="menu-panel absolute right-0 z-50 mt-3 w-[20rem] p-3">
          <div className="flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-3">
            {user?.avatarUrl ? (
              <div
                aria-label={user.name}
                className="h-11 w-11 rounded-full bg-cover bg-center"
                role="img"
                style={{ backgroundImage: `url("${user.avatarUrl}")` }}
              />
            ) : (
              <div className="grid h-11 w-11 place-items-center rounded-full bg-amber-200 text-sm font-semibold text-amber-900">
                {getInitials(user?.name)}
              </div>
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">{user?.name}</p>
              <p className="truncate text-xs text-slate-500">{user?.email}</p>
            </div>
          </div>

          <div className="mt-3 grid gap-2">
            <button
              className="secondary-btn inline-flex items-center justify-start gap-2 px-3 py-2 text-sm"
              onClick={() => {
                setOpen(false);
                setProfileOpen(true);
              }}
              type="button"
            >
              <UserRound size={15} /> Gerer mon profil
            </button>
            <Link className="secondary-btn inline-flex items-center justify-start gap-2 px-3 py-2 text-sm" href="/pricing" onClick={() => setOpen(false)}>
              <CreditCard size={15} /> Mon abonnement
            </Link>
            <button className="secondary-btn inline-flex items-center justify-start gap-2 px-3 py-2 text-sm" onClick={() => void logout()} type="button">
              <LogOut size={15} /> Deconnexion
            </button>
          </div>
        </div>
      ) : null}

      {profileOpen ? (
        <div className="fixed inset-0 z-[80] bg-slate-950/35 p-4 backdrop-blur-sm">
          <div className="mx-auto max-w-2xl rounded-[1.5rem] border border-slate-200 bg-white p-5 shadow-2xl md:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Profil</p>
                <h2 className="mt-2 text-2xl font-semibold text-slate-950">Gerer mon profil</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Mets a jour ton nom et ton avatar. L&apos;email reste informatif ici.
                </p>
              </div>
              <button className="secondary-btn p-2" onClick={() => setProfileOpen(false)} type="button">
                <X size={16} />
              </button>
            </div>

            <div className="mt-5 grid gap-5 md:grid-cols-[auto_1fr]">
              <div className="flex flex-col items-center gap-3">
                {previewAvatarUrl ? (
                  <div
                    aria-label={user?.name ?? "Avatar"}
                    className="h-24 w-24 rounded-full border border-slate-200 bg-cover bg-center shadow-sm"
                    role="img"
                    style={{ backgroundImage: `url("${previewAvatarUrl}")` }}
                  />
                ) : (
                  <div className="grid h-24 w-24 place-items-center rounded-full bg-amber-200 text-2xl font-semibold text-amber-900 shadow-sm">
                    {initials}
                  </div>
                )}
                <p className="text-xs text-slate-500">Apercu avatar</p>
              </div>

              <div className="space-y-4">
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">Nom</span>
                  <input className="soft-input" onChange={(event) => setName(event.target.value)} value={name} />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">Avatar URL</span>
                  <input
                    className="soft-input"
                    onChange={(event) => setAvatarUrl(event.target.value)}
                    placeholder="https://..."
                    value={avatarUrl}
                  />
                </label>

                <div className="grid gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 md:grid-cols-2">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">Email</p>
                    <p className="mt-1 text-sm font-medium text-slate-800">{user?.email}</p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">GitHub</p>
                    <p className="mt-1 text-sm font-medium text-slate-800">{user?.githubUsername ?? "Non connecte"}</p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">Plan</p>
                    <p className="mt-1 text-sm font-medium text-slate-800">{getPlanLabel(user?.subscription.plan)}</p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">Statut</p>
                    <p className="mt-1 text-sm font-medium text-slate-800">{user?.subscription.status}</p>
                  </div>
                </div>

                {error ? <p className="text-sm font-medium text-rose-600">{error}</p> : null}
                {info ? <p className="text-sm font-medium text-emerald-700">{info}</p> : null}

                <div className="flex flex-wrap gap-2">
                  <button className="primary-btn inline-flex items-center gap-2 px-4 py-2.5 text-sm" disabled={saving} onClick={() => void saveProfile()} type="button">
                    <Settings size={15} />
                    {saving ? "Enregistrement..." : "Enregistrer"}
                  </button>
                  <button className="secondary-btn px-4 py-2.5 text-sm" onClick={() => setProfileOpen(false)} type="button">
                    Fermer
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
