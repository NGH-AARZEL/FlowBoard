"use client";

import { Bell, CheckCheck } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiClient } from "@/lib/api-client";
import type { Notification } from "@/lib/types";

interface NotificationResponse {
  notifications: Notification[];
  unreadCount: number;
}

export function NotificationsPopover() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastFetchedAtRef = useRef(0);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const hasUnread = unreadCount > 0;

  const fetchNotifications = useCallback(async (options?: { force?: boolean; silent?: boolean }) => {
    const force = options?.force ?? false;
    const silent = options?.silent ?? false;

    if (!force && Date.now() - lastFetchedAtRef.current < 15000) {
      return;
    }

    if (!silent) {
      setLoading(true);
    }

    try {
      const response = await apiClient.get<NotificationResponse>("/notifications");
      setNotifications(response.notifications);
      setUnreadCount(response.unreadCount);
      lastFetchedAtRef.current = Date.now();
    } catch {
      // Silent fail keeps the top bar stable.
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (document.visibilityState === "visible") {
      void fetchNotifications({ force: true, silent: true });
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void fetchNotifications({ force: true, silent: true });
      }
    };

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchNotifications({ silent: true });
      }
    }, 60000);

    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.clearInterval(interval);
    };
  }, [fetchNotifications]);

  useEffect(() => {
    if (!open) {
      return;
    }

    void fetchNotifications({ force: true });

    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [fetchNotifications, open]);

  const markOneAsRead = async (id: string) => {
    await apiClient.post(`/notifications/${id}/read`);
    await fetchNotifications({ force: true });
  };

  const markAllAsRead = async () => {
    await apiClient.post("/notifications/read-all");
    await fetchNotifications({ force: true });
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        className="relative rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        <Bell size={18} />
        {hasUnread ? (
          <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
            {unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="menu-panel absolute right-0 z-50 mt-3 w-[22rem] p-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-semibold text-slate-900">Notifications</p>
            <button className="secondary-btn inline-flex items-center gap-1 px-2 py-1 text-xs" onClick={() => void markAllAsRead()} type="button">
              <CheckCheck size={14} /> Tout lire
            </button>
          </div>

          <div className="kanban-scroll max-h-80 space-y-2 overflow-auto pr-1">
            {loading ? <p className="text-xs text-slate-500">Chargement...</p> : null}
            {!loading && notifications.length === 0 ? <p className="text-xs text-slate-500">Aucune notification</p> : null}

            {notifications.map((notification) => (
              <button
                className={`w-full rounded-xl border px-3 py-2 text-left text-xs transition ${
                  notification.readAt
                    ? "border-slate-200 bg-white/85 text-slate-500"
                    : "border-sky-200 bg-sky-50 text-slate-800"
                }`}
                key={notification.id}
                onClick={() => void markOneAsRead(notification.id)}
                type="button"
              >
                <p className="font-medium">{notification.message}</p>
                <p className="mt-1 text-[11px] text-slate-400">{new Date(notification.createdAt).toLocaleString("fr-FR")}</p>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
