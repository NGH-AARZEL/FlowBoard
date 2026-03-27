"use client";

import { useEffect } from "react";
import { useAuthStore } from "@/store/auth.store";

export function AuthBootstrap() {
  const init = useAuthStore((state) => state.init);

  useEffect(() => {
    void init();
  }, [init]);

  return null;
}
