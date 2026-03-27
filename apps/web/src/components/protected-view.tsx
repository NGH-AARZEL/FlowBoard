"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuthStore } from "@/store/auth.store";

interface ProtectedViewProps {
  children: React.ReactNode;
}

export function ProtectedView({ children }: ProtectedViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const safePathname = pathname ?? "";
  const { user, initialized } = useAuthStore();
  const isInactiveClient =
    user?.subscription.status === "INACTIVE" && user?.subscription.plan !== "FREE";
  const isSupportRoute =
    safePathname.startsWith("/pricing") ||
    safePathname.startsWith("/faq");

  useEffect(() => {
    if (!initialized) {
      return;
    }

    if (!user) {
      router.replace("/login");
      return;
    }

    if (isInactiveClient && !isSupportRoute) {
      router.replace("/pricing?mode=inactive");
    }
  }, [initialized, isInactiveClient, isSupportRoute, router, user]);

  if (!initialized || !user || (isInactiveClient && !isSupportRoute)) {
    return (
      <div className="relative z-10 grid min-h-[50vh] place-items-center px-4">
        <div className="surface-panel rounded-full px-4 py-2 text-sm text-slate-700">
          Chargement de la session...
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
