"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CircleHelp,
  CreditCard,
  KanbanSquare,
  LayoutTemplate,
  Plus,
  Search,
  Sparkles
} from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";

interface PrimaryAction {
  label: string;
  href?: string;
  onClick?: () => void;
}

interface CloudShellProps {
  title: string;
  subtitle: string;
  userName?: string;
  searchPlaceholder?: string;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  primaryAction?: PrimaryAction;
  sidebarContent?: React.ReactNode;
  children: React.ReactNode;
}

const navItems = [
  {
    href: "/boards",
    label: "Tableaux",
    icon: KanbanSquare,
    isActive: (pathname: string) => pathname.startsWith("/boards")
  },
  {
    href: "/boards#templates",
    label: "Modeles",
    icon: LayoutTemplate,
    isActive: () => false
  },
  {
    href: "/pricing",
    label: "Abonnement",
    icon: CreditCard,
    isActive: (pathname: string) => pathname === "/pricing"
  },
  {
    href: "/faq",
    label: "FAQ",
    icon: CircleHelp,
    isActive: (pathname: string) => pathname === "/faq"
  }
];

const HeaderIconPlaceholder = () => (
  <div aria-hidden className="h-9 w-9 rounded-lg bg-slate-100" />
);

const AvatarPlaceholder = () => (
  <div aria-hidden className="h-9 w-9 rounded-full border border-slate-200 bg-slate-100" />
);

const NotificationsPopover = dynamic(
  () => import("@/components/notifications-popover").then((mod) => mod.NotificationsPopover),
  {
    ssr: false,
    loading: () => <HeaderIconPlaceholder />
  }
);

const ProfileMenu = dynamic(
  () => import("@/components/profile-menu").then((mod) => mod.ProfileMenu),
  {
    ssr: false,
    loading: () => <AvatarPlaceholder />
  }
);

export function CloudShell({
  title,
  subtitle,
  userName,
  searchPlaceholder = "Parcourir",
  searchValue = "",
  onSearchChange,
  primaryAction,
  sidebarContent,
  children
}: CloudShellProps) {
  const pathname = usePathname();

  const renderPrimaryAction = () => {
    if (!primaryAction) {
      return null;
    }

    const content = (
      <>
        <Plus size={15} />
        {primaryAction.label}
      </>
    );

    if (primaryAction.href) {
      return (
        <Link
          className="primary-btn inline-flex items-center gap-1.5 px-3 py-2 text-sm"
          href={primaryAction.href}
        >
          {content}
        </Link>
      );
    }

    return (
      <button
        className="primary-btn inline-flex items-center gap-1.5 px-3 py-2 text-sm"
        onClick={primaryAction.onClick}
        type="button"
      >
        {content}
      </button>
    );
  };

  const searchInput = (
    <label className="relative block w-full">
      <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
      <input
        className="w-full rounded-lg border border-slate-300 bg-white px-10 py-2 text-sm text-slate-700 outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
        onChange={(event) => onSearchChange?.(event.target.value)}
        placeholder={searchPlaceholder}
        readOnly={!onSearchChange}
        value={searchValue}
      />
    </label>
  );

  return (
    <main className="cloud-shell min-h-screen">
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-2 px-3 sm:px-4">
          <Link
            className="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 transition hover:bg-slate-100"
            href="/boards"
          >
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#0c66e4] text-white">
              <KanbanSquare size={17} />
            </span>
            <span className="hidden text-sm font-semibold text-slate-800 sm:inline">FlowBoard</span>
          </Link>

          <div className="hidden min-w-0 flex-1 items-center gap-3 md:flex">
            <span className="truncate text-sm font-medium text-slate-500">{title}</span>
            <div className="max-w-3xl flex-1">{searchInput}</div>
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            {renderPrimaryAction()}
            <ThemeToggle />
            <Link className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900" href="/boards#templates">
              <Sparkles size={16} />
            </Link>
            <NotificationsPopover />
            <Link className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900" href="/faq">
              <CircleHelp size={16} />
            </Link>
            <ProfileMenu />
          </div>
        </div>

        <div className="mx-auto max-w-[1600px] px-3 pb-2 md:hidden sm:px-4">
          {searchInput}
        </div>

        <div className="mx-auto flex max-w-[1600px] gap-2 overflow-x-auto border-t border-slate-100 px-3 py-2 lg:hidden sm:px-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = item.isActive(pathname);

            return (
              <Link
                className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition ${
                  isActive
                    ? "bg-sky-50 text-sky-700"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
                href={item.href}
                key={`mobile-${item.label}`}
              >
                <Icon size={15} />
                {item.label}
              </Link>
            );
          })}
        </div>
      </header>

      <div className="mx-auto flex max-w-[1600px] gap-6 px-3 py-5 sm:px-4">
        <aside className="hidden w-72 shrink-0 lg:block">
          <div className="sticky top-[4.8rem] space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Navigation</p>
              <nav className="mt-3 space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = item.isActive(pathname);

                  return (
                    <Link
                      className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                        isActive
                          ? "bg-sky-50 text-sky-700"
                          : "text-slate-700 hover:bg-slate-100 hover:text-slate-950"
                      }`}
                      href={item.href}
                      key={item.label}
                    >
                      <Icon size={16} />
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">{title}</p>
              <p className="mt-2 text-sm text-slate-600">{subtitle}</p>
            </div>

            {sidebarContent}
          </div>
        </aside>

        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </main>
  );
}
