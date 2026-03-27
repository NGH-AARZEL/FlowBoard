"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Building2,
  Clock3,
  CreditCard,
  Download,
  Github,
  LayoutGrid,
  LockKeyhole,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Users
} from "lucide-react";
import { billingApi } from "@/lib/billing-api";
import { boardCoverPresets, getBoardCoverStyle } from "@/lib/board-cover";
import { CloudShell } from "@/components/cloud-shell";
import { ProtectedView } from "@/components/protected-view";
import { authApi } from "@/lib/auth-api";
import { apiClient } from "@/lib/api-client";
import { getPlanLabel, getWorkspaceLimitLabel } from "@/lib/subscription";
import type { WorkspaceQuota, WorkspaceSummary } from "@/lib/types";
import { workspaceApi } from "@/lib/workspace-api";
import { useAuthStore } from "@/store/auth.store";

interface BoardSummary {
  id: string;
  title: string;
  description: string | null;
  coverId?: string | null;
  coverImageUrl?: string | null;
  githubEnabled: boolean;
  githubRepository: string | null;
  workspaceId: string;
  updatedAt: string;
  workspace: {
    id: string;
    name: string;
    description: string | null;
    ownerId: string;
  };
  members: Array<{
    role: string;
    customRoleId?: string | null;
    customRole?: {
      id: string;
      name: string;
      baseRole: string;
    } | null;
  }>;
  _count: {
    lists: number;
    members: number;
  };
}

type BoardSortMode = "UPDATED_DESC" | "TITLE_ASC" | "MEMBERS_DESC" | "LISTS_DESC";
type BoardRoleFilter = "ALL" | "OWNER" | "ADMIN" | "MEMBER" | "VIEWER";

interface BoardTemplate {
  id: string;
  label: string;
  title: string;
  description: string;
  accent: string;
  coverPresetId: (typeof boardCoverPresets)[number]["id"];
}

const boardTemplates: BoardTemplate[] = [
  {
    id: "kanban",
    label: "Modele Kanban",
    title: "Roadmap Produit",
    description: "Vision, priorites et livraisons trimestrielles.",
    accent:
      "radial-gradient(circle at 15% 20%, rgba(255,255,255,0.38), transparent 25%), linear-gradient(135deg, #f78c6b 0%, #8ad6ff 45%, #00a3bf 100%)",
    coverPresetId: "sunrise"
  },
  {
    id: "sprint",
    label: "Sprint",
    title: "Sprint Delivery",
    description: "Suivi sprint, QA, blocages et release notes.",
    accent:
      "radial-gradient(circle at 85% 10%, rgba(255,255,255,0.3), transparent 24%), linear-gradient(135deg, #7c5cff 0%, #d84c8f 55%, #f06f5d 100%)",
    coverPresetId: "nebula"
  },
  {
    id: "ops",
    label: "Operations",
    title: "Incident Ops",
    description: "Monitoring, mitigation, post-mortem et actions correctives.",
    accent:
      "radial-gradient(circle at 20% 80%, rgba(255,255,255,0.24), transparent 28%), linear-gradient(135deg, #1450d2 0%, #0ea5e9 55%, #06b6d4 100%)",
    coverPresetId: "lagoon"
  }
];

const boardSortLabels: Record<BoardSortMode, string> = {
  UPDATED_DESC: "Activite recente",
  TITLE_ASC: "Titre",
  MEMBERS_DESC: "Membres",
  LISTS_DESC: "Listes"
};

const boardRoleLabels: Record<BoardRoleFilter, string> = {
  ALL: "Tous les roles",
  OWNER: "Owner",
  ADMIN: "Admin",
  MEMBER: "Member",
  VIEWER: "Viewer"
};

const getMembershipBaseRole = (board: BoardSummary) => {
  return (board.members[0]?.customRole?.baseRole ?? board.members[0]?.role ?? "MEMBER").toUpperCase();
};

const getMembershipLabel = (board: BoardSummary) => {
  const baseRole = getMembershipBaseRole(board);
  const customRoleName = board.members[0]?.customRole?.name;
  return customRoleName ? `${customRoleName} (${baseRole})` : baseRole;
};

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

const formatUpdatedAt = (value: string) =>
  new Date(value).toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  });

export default function BoardsPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requestedWorkspaceId = searchParams.get("workspaceId");
  const { user, setUser } = useAuthStore();

  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [quota, setQuota] = useState<WorkspaceQuota | null>(null);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState("");
  const [loadingBoards, setLoadingBoards] = useState(true);
  const [loadingWorkspaces, setLoadingWorkspaces] = useState(true);
  const [showCreateBoardPanel, setShowCreateBoardPanel] = useState(false);
  const [showCreateWorkspacePanel, setShowCreateWorkspacePanel] = useState(false);
  const [boardQuery, setBoardQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<BoardRoleFilter>("ALL");
  const [sortMode, setSortMode] = useState<BoardSortMode>("UPDATED_DESC");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [coverPresetId, setCoverPresetId] =
    useState<(typeof boardCoverPresets)[number]["id"] | null>("sunrise");
  const [coverImageUrl, setCoverImageUrl] = useState("");
  const [githubEnabled, setGithubEnabled] = useState(false);
  const [githubRepository, setGithubRepository] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [workspaceDescription, setWorkspaceDescription] = useState("");
  const [creatingBoard, setCreatingBoard] = useState(false);
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const [deletingBoardId, setDeletingBoardId] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createInfo, setCreateInfo] = useState<string | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [workspaceInfo, setWorkspaceInfo] = useState<string | null>(null);
  const [boardActionError, setBoardActionError] = useState<string | null>(null);
  const [boardActionInfo, setBoardActionInfo] = useState<string | null>(null);
  const [billingBusy, setBillingBusy] = useState<"checkout" | "portal" | "sync" | null>(null);
  const [billingError, setBillingError] = useState<string | null>(null);
  const [billingInfo, setBillingInfo] = useState<string | null>(null);
  const createBoardRef = useRef<HTMLDivElement | null>(null);
  const createWorkspaceRef = useRef<HTMLDivElement | null>(null);

  const subscription = user?.subscription;
  const hasGithubAccess = Boolean(subscription?.hasGithubAccess);
  const planLabel = getPlanLabel(subscription?.plan);
  const deferredBoardQuery = useDeferredValue(boardQuery);

  const loadBoards = async () => {
    setLoadingBoards(true);
    try {
      const response = await apiClient.get<{ boards: BoardSummary[] }>("/boards");
      setBoards(response.boards);
    } finally {
      setLoadingBoards(false);
    }
  };

  const loadWorkspaces = async () => {
    setLoadingWorkspaces(true);
    try {
      const response = await workspaceApi.list();
      setWorkspaces(response.workspaces);
      setQuota(response.quota);
    } finally {
      setLoadingWorkspaces(false);
    }
  };

  useEffect(() => {
    void Promise.all([loadBoards(), loadWorkspaces()]);
  }, []);

  useEffect(() => {
    if (!workspaces.length) {
      setActiveWorkspaceId("");
      return;
    }

    const requestedWorkspace = requestedWorkspaceId
      ? workspaces.find((workspace) => workspace.id === requestedWorkspaceId)
      : null;

    if (requestedWorkspace) {
      setActiveWorkspaceId((current) =>
        current === requestedWorkspace.id ? current : requestedWorkspace.id
      );
      return;
    }

    setActiveWorkspaceId((current) => {
      if (current && workspaces.some((workspace) => workspace.id === current)) {
        return current;
      }

      return workspaces[0]?.id ?? "";
    });
  }, [requestedWorkspaceId, workspaces]);

  useEffect(() => {
    if (!activeWorkspaceId || requestedWorkspaceId === activeWorkspaceId) {
      return;
    }

    router.replace(`${pathname}?workspaceId=${encodeURIComponent(activeWorkspaceId)}`, {
      scroll: false
    });
  }, [activeWorkspaceId, pathname, requestedWorkspaceId, router]);

  useEffect(() => {
    if (!hasGithubAccess && githubEnabled) {
      setGithubEnabled(false);
      setGithubRepository("");
    }
  }, [githubEnabled, hasGithubAccess]);

  useEffect(() => {
    if (!loadingBoards && !loadingWorkspaces && workspaces.length > 0 && boards.length === 0) {
      setShowCreateBoardPanel(true);
    }
  }, [boards.length, loadingBoards, loadingWorkspaces, workspaces.length]);

  useEffect(() => {
    const checkoutState = searchParams.get("checkout");
    if (checkoutState !== "success" && checkoutState !== "canceled") {
      return;
    }

    let cancelled = false;

    const run = async () => {
      if (checkoutState === "canceled") {
        setBillingInfo("Paiement annule. L'abonnement n'a pas ete modifie.");
        return;
      }

      setBillingBusy("sync");
      setBillingError(null);
      try {
        await billingApi.sync();
        const response = await authApi.me();
        if (cancelled) {
          return;
        }
        setUser(response.user);
        setBillingInfo("Paiement confirme. Le nouveau quota a ete active.");
      } catch (error) {
        if (cancelled) {
          return;
        }
        setBillingError(
          error instanceof Error ? error.message : "Impossible de synchroniser l'abonnement."
        );
      } finally {
        if (!cancelled) {
          setBillingBusy(null);
        }
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [searchParams, setUser]);

  const activeWorkspace = useMemo(
    () => workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? null,
    [activeWorkspaceId, workspaces]
  );

  const workspaceBoards = useMemo(
    () => boards.filter((board) => board.workspaceId === activeWorkspaceId),
    [activeWorkspaceId, boards]
  );

  const filteredBoards = useMemo(() => {
    const query = deferredBoardQuery.trim().toLowerCase();

    return workspaceBoards.filter((board) => {
      const matchesQuery =
        query.length === 0 ||
        board.title.toLowerCase().includes(query) ||
        (board.description ?? "").toLowerCase().includes(query) ||
        (board.githubRepository ?? "").toLowerCase().includes(query);

      const userRole = getMembershipBaseRole(board);
      const matchesRole = roleFilter === "ALL" || userRole === roleFilter;

      return matchesQuery && matchesRole;
    });
  }, [deferredBoardQuery, roleFilter, workspaceBoards]);

  const visibleBoards = useMemo(() => {
    switch (sortMode) {
      case "TITLE_ASC":
        return [...filteredBoards].sort((a, b) =>
          a.title.localeCompare(b.title, "fr", { sensitivity: "base" })
        );
      case "MEMBERS_DESC":
        return [...filteredBoards].sort((a, b) => b._count.members - a._count.members);
      case "LISTS_DESC":
        return [...filteredBoards].sort((a, b) => b._count.lists - a._count.lists);
      case "UPDATED_DESC":
      default:
        return [...filteredBoards].sort(
          (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        );
    }
  }, [filteredBoards, sortMode]);

  const recentBoards = useMemo(
    () =>
      [...boards]
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .slice(0, 4),
    [boards]
  );

  const totalMembers = useMemo(
    () => workspaceBoards.reduce((sum, board) => sum + board._count.members, 0),
    [workspaceBoards]
  );
  const githubBoardsCount = useMemo(
    () => workspaceBoards.filter((board) => board.githubEnabled).length,
    [workspaceBoards]
  );
  const latestWorkspaceBoard = useMemo(
    () =>
      [...workspaceBoards].sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      )[0] ?? null,
    [workspaceBoards]
  );

  const canCreateWorkspace = quota ? quota.isUnlimited || (quota.remaining ?? 0) > 0 : true;
  const workspaceLimitLabel = quota?.isUnlimited
    ? "Illimite"
    : quota?.limit
      ? `${quota.limit} espaces`
      : getWorkspaceLimitLabel(subscription?.plan);
  const activeRoleLabel = boardRoleLabels[roleFilter];
  const activeSortLabel = boardSortLabels[sortMode];
  const activeBoardFilters =
    roleFilter !== "ALL" || deferredBoardQuery.trim().length > 0 ? "Filtres actifs" : "Vue large";
  const hiddenBoardsCount = Math.max(workspaceBoards.length - visibleBoards.length, 0);

  const scrollToPanel = (element: HTMLDivElement | null) => {
    window.setTimeout(() => {
      element?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 20);
  };

  const openCreateBoardPanel = () => {
    if (!activeWorkspace) {
      setBoardActionError("Selectionne un espace de travail avant de creer un tableau.");
      setBoardActionInfo(null);
      return;
    }

    setBoardActionError(null);
    setShowCreateBoardPanel(true);
    scrollToPanel(createBoardRef.current);
  };

  const openCreateWorkspacePanel = () => {
    setShowCreateWorkspacePanel(true);
    scrollToPanel(createWorkspaceRef.current);
  };

  const applyTemplate = (templateId: string) => {
    const template = boardTemplates.find((entry) => entry.id === templateId);
    if (!template) {
      return;
    }

    setTitle(template.title);
    setDescription(template.description);
    setCoverPresetId(template.coverPresetId);
    setCoverImageUrl("");
    setShowCreateBoardPanel(true);
    setCreateError(null);
    setCreateInfo(`Modele applique: ${template.label}.`);
    scrollToPanel(createBoardRef.current);
  };

  const createWorkspace = async (event: FormEvent) => {
    event.preventDefault();
    if (!workspaceName.trim()) {
      return;
    }

    setCreatingWorkspace(true);
    setWorkspaceError(null);
    setWorkspaceInfo(null);
    try {
      const response = await workspaceApi.create({
        name: workspaceName.trim(),
        description: workspaceDescription.trim()
      });

      setWorkspaces((previous) => [...previous, response.workspace]);
      setQuota(response.quota);
      setActiveWorkspaceId(response.workspace.id);
      setWorkspaceName("");
      setWorkspaceDescription("");
      setWorkspaceInfo(`Espace cree: ${response.workspace.name}`);
      setShowCreateWorkspacePanel(false);
    } catch (error) {
      setWorkspaceError(
        error instanceof Error ? error.message : "Creation de l'espace impossible."
      );
    } finally {
      setCreatingWorkspace(false);
    }
  };

  const createBoard = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !activeWorkspace) {
      return;
    }

    setCreatingBoard(true);
    setCreateError(null);
    setCreateInfo(null);
    try {
      const response = await apiClient.post<{
        board: { id: string };
        syncedGithubMembers: number;
        syncedGithubIssues: number;
        syncedGithubComments: number;
        githubSyncWarning: string | null;
      }>("/boards", {
        workspaceId: activeWorkspace.id,
        title,
        description,
        cover: {
          presetId: coverImageUrl.trim() ? null : coverPresetId,
          imageUrl: coverImageUrl.trim() || null
        },
        github: {
          enabled: hasGithubAccess ? githubEnabled : false,
          repository: hasGithubAccess && githubEnabled ? githubRepository : ""
        }
      });

      setTitle("");
      setDescription("");
      setCoverPresetId("sunrise");
      setCoverImageUrl("");
      setGithubEnabled(false);
      setGithubRepository("");
      await loadBoards();

      if (response.githubSyncWarning) {
        setCreateInfo(`Tableau cree. Sync GitHub en attente: ${response.githubSyncWarning}`);
      } else if (githubEnabled) {
        setCreateInfo(
          `Tableau cree. ${response.syncedGithubIssues} issue(s), ${response.syncedGithubComments} commentaire(s) et ${response.syncedGithubMembers} membre(s) synchronises.`
        );
      } else {
        setCreateInfo("Tableau cree avec succes.");
      }
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : "Creation impossible.");
    } finally {
      setCreatingBoard(false);
    }
  };

  const deleteBoard = async (board: BoardSummary) => {
    const role = getMembershipBaseRole(board);
    if (role !== "OWNER") {
      setBoardActionError("Seul le owner peut supprimer ce tableau.");
      setBoardActionInfo(null);
      return;
    }

    const confirmed = window.confirm(
      `Supprimer le tableau "${board.title}" ? Cette action est definitive.`
    );
    if (!confirmed) {
      return;
    }

    setDeletingBoardId(board.id);
    setBoardActionError(null);
    setBoardActionInfo(null);
    try {
      await apiClient.delete<void>(`/boards/${board.id}`);
      setBoards((previous) => previous.filter((entry) => entry.id !== board.id));
      setBoardActionInfo(`Tableau supprime: ${board.title}`);
    } catch (error) {
      setBoardActionError(error instanceof Error ? error.message : "Suppression impossible.");
    } finally {
      setDeletingBoardId(null);
    }
  };

  const startCheckout = async () => {
    setBillingBusy("checkout");
    setBillingError(null);
    setBillingInfo(null);
    try {
      const response = await billingApi.createCheckoutSession();
      window.location.href = response.url;
    } catch (error) {
      setBillingError(error instanceof Error ? error.message : "Impossible d'ouvrir le paiement.");
      setBillingBusy(null);
    }
  };

  const openBillingPortal = async () => {
    setBillingBusy("portal");
    setBillingError(null);
    setBillingInfo(null);
    try {
      const response = await billingApi.createPortalSession();
      window.location.href = response.url;
    } catch (error) {
      setBillingError(
        error instanceof Error ? error.message : "Impossible d'ouvrir le portail d'abonnement."
      );
      setBillingBusy(null);
    }
  };

  const exportBoardsCsv = () => {
    const header = [
      "Workspace",
      "Title",
      "Description",
      "Role",
      "Lists",
      "Members",
      "GitHubEnabled",
      "GitHubRepository",
      "UpdatedAt"
    ];
    const rows = visibleBoards.map((board) => [
      board.workspace.name,
      board.title,
      board.description ?? "",
      getMembershipLabel(board),
      String(board._count.lists),
      String(board._count.members),
      board.githubEnabled ? "yes" : "no",
      board.githubRepository ?? "",
      board.updatedAt
    ]);

    const escapeCell = (value: string) => `"${value.replaceAll('"', '""')}"`;
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => escapeCell(cell)).join(","))
      .join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `flowboard-${activeWorkspace?.name ?? "workspace"}-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const sidebarContent = (
    <div className="space-y-4">
      <section className="surface-panel rounded-[1.35rem] p-5">
        <p className="section-caption">Vue rapide</p>
        <div className="mt-4 grid gap-3">
          <div className="section-kpi-card">
            <p className="text-2xl font-semibold text-slate-950">
              {loadingWorkspaces ? "..." : workspaces.length}
            </p>
            <p className="mt-1 text-sm muted-copy">espace(s) disponibles</p>
          </div>
          <div className="section-kpi-card">
            <p className="text-2xl font-semibold text-slate-950">{workspaceBoards.length}</p>
            <p className="mt-1 text-sm muted-copy">tableaux dans l&apos;espace actif</p>
          </div>
          <div className="section-kpi-card">
            <p className="text-lg font-semibold text-slate-950">{workspaceLimitLabel}</p>
            <p className="mt-1 text-sm muted-copy">limite du plan {planLabel}</p>
          </div>
        </div>
        {quota ? (
          <p className="mt-4 text-xs uppercase tracking-[0.12em] text-slate-500">
            Utilisation: {quota.used}
            {quota.isUnlimited ? " / illimite" : ` / ${quota.limit}`}
          </p>
        ) : null}
        <button
          className="secondary-btn mt-4 w-full px-4 py-2.5 text-sm"
          disabled={!canCreateWorkspace || creatingWorkspace}
          onClick={openCreateWorkspacePanel}
          type="button"
        >
          <Plus className="mr-1 inline-block" size={14} />
          Nouvel espace
        </button>
      </section>

      <section className="surface-panel rounded-[1.35rem] p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="section-caption">Espaces de travail</p>
            <p className="mt-2 text-sm muted-copy">Bascule rapidement entre tes contextes.</p>
          </div>
          <span className="badge-pill">{workspaces.length}</span>
        </div>
        <div className="mt-4 space-y-3">
          {workspaces.map((workspace) => {
            const isActive = workspace.id === activeWorkspaceId;
            const boardTotal =
              workspace._count?.boards ??
              boards.filter((board) => board.workspaceId === workspace.id).length;

            return (
              <button
                className={`w-full rounded-[1.1rem] border px-4 py-4 text-left transition ${
                  isActive
                    ? "border-sky-200 bg-sky-50 text-sky-800 shadow-sm"
                    : "border-slate-200 bg-white hover:-translate-y-0.5 hover:bg-slate-50"
                }`}
                key={workspace.id}
                onClick={() => setActiveWorkspaceId(workspace.id)}
                type="button"
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`grid h-11 w-11 place-items-center rounded-xl text-sm font-semibold text-white ${
                      isActive ? "bg-sky-600" : "bg-slate-900"
                    }`}
                  >
                    {getInitials(workspace.name)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-3">
                      <p className="truncate text-sm font-semibold">{workspace.name}</p>
                      <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                        {isActive ? "Actif" : "Ouvrir"}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-500">
                      {workspace.description ?? "Aucune description"}
                    </p>
                    <p className="mt-2 text-xs font-medium text-slate-600">{boardTotal} tableau(x)</p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <section className="surface-panel rounded-[1.35rem] p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="section-caption">Tableaux recents</p>
            <p className="mt-2 text-sm muted-copy">Les derniers tableaux consultes restent visibles ici.</p>
          </div>
          <Clock3 className="text-slate-400" size={16} />
        </div>
        <div className="mt-4 space-y-3">
          {recentBoards.length === 0 ? (
            <p className="surface-muted rounded-[1.1rem] px-4 py-4 text-sm text-slate-600">
              Aucun tableau recent.
            </p>
          ) : null}

          {recentBoards.map((board) => (
            <Link
              className="board-tile flex items-center gap-3 rounded-[1.1rem] px-4 py-3"
              href={`/boards/${board.id}`}
              key={board.id}
            >
              <span
                className="h-11 w-11 rounded-xl border border-white/40 shadow-sm"
                style={getBoardCoverStyle({
                  coverId: board.coverId,
                  coverImageUrl: board.coverImageUrl,
                  seed: board.title + board.id
                })}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-800">{board.title}</p>
                <p className="mt-1 text-xs text-slate-500">{board.workspace.name}</p>
                <p className="mt-1 text-[11px] uppercase tracking-[0.08em] text-slate-400">
                  Maj {formatUpdatedAt(board.updatedAt)}
                </p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section className="surface-panel rounded-[1.35rem] p-5">
        <p className="section-caption">Abonnement</p>
        <p className="mt-3 text-lg font-semibold text-slate-900">Plan {planLabel}</p>
        <p className="mt-2 text-sm text-slate-600">
          {hasGithubAccess
            ? "GitHub et quota etendu disponibles."
            : "Passe au Pro pour debloquer plus d'espaces et GitHub."}
        </p>
        <button
          className="secondary-btn mt-4 w-full px-4 py-2.5 text-sm"
          disabled={billingBusy !== null}
          onClick={() => void (hasGithubAccess ? openBillingPortal() : startCheckout())}
          type="button"
        >
          {hasGithubAccess ? "Gerer le plan" : "Passer au Pro"}
        </button>
      </section>
    </div>
  );

  return (
    <ProtectedView>
      <CloudShell
        primaryAction={{ label: "Creer", onClick: openCreateBoardPanel }}
        searchPlaceholder="Parcourir les tableaux"
        searchValue={boardQuery}
        onSearchChange={setBoardQuery}
        sidebarContent={sidebarContent}
        subtitle="Organise plusieurs espaces de travail et leurs tableaux"
        title={activeWorkspace?.name ?? "Espaces de travail"}
        userName={user?.name}
      >
        <div className="w-full space-y-6">
          <header className="management-hero p-6 text-slate-900 md:p-8">
            <div className="relative z-10 grid gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(320px,0.95fr)]">
              <div className="min-w-0">
                <p className="badge-pill">
                  <Building2 size={13} /> Espace de travail actif
                </p>
                <h1 className="mt-4 text-3xl font-bold md:text-[2.85rem]">
                  {activeWorkspace?.name ?? "Chargement des espaces"}
                </h1>
                <p className="mt-3 max-w-3xl text-base leading-7 muted-copy">
                  {activeWorkspace?.description ??
                    "Un espace de travail regroupe plusieurs tableaux et definit leur cadre general."}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <span className="badge-pill">Plan {planLabel}</span>
                  <span className="badge-pill">{workspaceLimitLabel}</span>
                  <span className="badge-pill">{workspaceBoards.length} tableaux</span>
                  <span className="badge-pill">{githubBoardsCount} integration(s) GitHub</span>
                </div>

                <div className="mt-7 flex flex-wrap gap-3">
                  <button
                    className="primary-btn inline-flex items-center gap-2 px-5 py-3 text-sm"
                    onClick={openCreateBoardPanel}
                    type="button"
                  >
                    <Plus size={16} /> Creer un tableau
                  </button>
                  <button
                    className="secondary-btn inline-flex items-center gap-2 px-5 py-3 text-sm"
                    disabled={!canCreateWorkspace}
                    onClick={openCreateWorkspacePanel}
                    type="button"
                  >
                    <Building2 size={16} /> Nouvel espace
                  </button>
                  <Link
                    className="secondary-btn inline-flex items-center gap-2 px-5 py-3 text-sm"
                    href="/pricing"
                  >
                    <CreditCard size={16} /> Abonnements
                  </Link>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-1">
                <div className="section-kpi-card p-5">
                  <span className="section-kpi-icon">
                    <LayoutGrid size={16} />
                  </span>
                  <p className="mt-4 text-3xl font-semibold text-slate-950">{workspaceBoards.length}</p>
                  <p className="mt-1 text-sm muted-copy">tableaux ouverts dans cet espace</p>
                </div>
                <div className="section-kpi-card p-5">
                  <span className="section-kpi-icon">
                    <Users size={16} />
                  </span>
                  <p className="mt-4 text-3xl font-semibold text-slate-950">{totalMembers}</p>
                  <p className="mt-1 text-sm muted-copy">membre(s) visibles dans l&apos;espace actif</p>
                </div>
                <div className="section-kpi-card p-5">
                  <span className="section-kpi-icon">
                    <Clock3 size={16} />
                  </span>
                  <p className="mt-4 text-lg font-semibold text-slate-950">
                    {latestWorkspaceBoard ? formatUpdatedAt(latestWorkspaceBoard.updatedAt) : "Aucune activite"}
                  </p>
                  <p className="mt-1 text-sm muted-copy">derniere mise a jour relevee</p>
                </div>
              </div>
            </div>
          </header>

          {billingInfo ? (
            <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
              {billingInfo}
            </p>
          ) : null}
          {billingError ? (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
              {billingError}
            </p>
          ) : null}
          {workspaceInfo ? (
            <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
              {workspaceInfo}
            </p>
          ) : null}
          {workspaceError ? (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
              {workspaceError}
            </p>
          ) : null}

          <section className="management-section p-5 md:p-7">
            <div className="section-heading-row">
              <div>
                <p className="section-caption">Espaces de travail</p>
                <h2 className="section-title mt-2">Choisir l&apos;espace actif</h2>
                <p className="section-subtitle">
                  Chaque espace garde son contexte, ses tableaux et son rythme. La navigation a ete
                  volontairement aeree pour eviter l&apos;effet tasse.
                </p>
              </div>
              <button
                className="secondary-btn inline-flex items-center gap-2 px-4 py-2.5 text-sm"
                disabled={!canCreateWorkspace}
                onClick={openCreateWorkspacePanel}
                type="button"
              >
                <Plus size={14} /> Nouvel espace
              </button>
            </div>

            <div className="mt-6 grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(300px,0.95fr)]">
              <div className="grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
                {workspaces.map((workspace) => {
                  const isActive = workspace.id === activeWorkspaceId;
                  const boardTotal =
                    workspace._count?.boards ??
                    boards.filter((board) => board.workspaceId === workspace.id).length;

                  return (
                    <button
                      className={`section-kpi-card min-h-[14rem] p-5 text-left ${
                        isActive
                          ? "border-sky-200 bg-sky-50 shadow-md"
                          : "hover:-translate-y-0.5"
                      }`}
                      key={workspace.id}
                      onClick={() => setActiveWorkspaceId(workspace.id)}
                      type="button"
                    >
                      <div className="flex h-full flex-col">
                        <div className="flex items-start gap-4">
                          <div
                            className={`grid h-14 w-14 place-items-center rounded-2xl text-base font-semibold text-white ${
                              isActive ? "bg-sky-600" : "bg-slate-900"
                            }`}
                          >
                            {getInitials(workspace.name)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate text-lg font-semibold text-slate-900">
                                {workspace.name}
                              </p>
                              <span className="badge-pill">{isActive ? "Actif" : "Pret"}</span>
                            </div>
                            <p className="mt-3 line-clamp-3 text-sm leading-6 muted-copy">
                              {workspace.description ?? "Aucune description pour cet espace."}
                            </p>
                          </div>
                        </div>

                        <div className="mt-auto grid gap-3 pt-6 sm:grid-cols-2">
                          <div className="surface-muted rounded-[1rem] p-3">
                            <p className="text-xs uppercase tracking-[0.12em] text-slate-500">
                              Tableaux
                            </p>
                            <p className="mt-2 text-xl font-semibold text-slate-900">
                              {boardTotal}
                            </p>
                          </div>
                          <div className="surface-muted rounded-[1rem] p-3">
                            <p className="text-xs uppercase tracking-[0.12em] text-slate-500">
                              Statut
                            </p>
                            <p className="mt-2 text-sm font-semibold text-slate-900">
                              {isActive ? "Ouvert maintenant" : "Disponible a l'ouverture"}
                            </p>
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <aside className="surface-muted rounded-[1.45rem] p-5">
                <p className="section-caption">Espace selectionne</p>
                <div className="mt-4 board-tile rounded-[1.4rem] p-5">
                  <div className="flex items-start gap-4">
                    <div className="grid h-14 w-14 place-items-center rounded-2xl bg-slate-900 text-base font-semibold text-white">
                      {getInitials(activeWorkspace?.name)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xl font-semibold text-slate-900">
                        {activeWorkspace?.name ?? "Aucun espace selectionne"}
                      </p>
                      <p className="mt-2 text-sm leading-6 muted-copy">
                        {activeWorkspace?.description ??
                          "Selectionne un espace pour afficher ses tableaux et ses actions principales."}
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                    <div className="section-kpi-card p-4">
                      <p className="text-xs uppercase tracking-[0.12em] text-slate-500">
                        Capacite actuelle
                      </p>
                      <p className="mt-2 text-lg font-semibold text-slate-900">
                        {workspaceLimitLabel}
                      </p>
                      <p className="mt-1 text-sm muted-copy">Plan {planLabel}</p>
                    </div>
                    <div className="section-kpi-card p-4">
                      <p className="text-xs uppercase tracking-[0.12em] text-slate-500">
                        Collaboration
                      </p>
                      <p className="mt-2 text-lg font-semibold text-slate-900">
                        {totalMembers} membre(s)
                      </p>
                      <p className="mt-1 text-sm muted-copy">
                        {githubBoardsCount} tableau(x) connecte(s) a GitHub
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 flex flex-wrap gap-3">
                    <button
                      className="secondary-btn inline-flex items-center gap-2 px-4 py-2.5 text-sm"
                      onClick={exportBoardsCsv}
                      type="button"
                    >
                      <Download size={14} /> Export CSV
                    </button>
                    <button
                      className="secondary-btn inline-flex items-center gap-2 px-4 py-2.5 text-sm"
                      onClick={openCreateBoardPanel}
                      type="button"
                    >
                      <Plus size={14} /> Nouveau tableau
                    </button>
                  </div>
                </div>
              </aside>
            </div>
          </section>

          <section className="management-section p-5 md:p-7" id="workspace">
            <div className="section-heading-row">
              <div className="flex items-start gap-4">
                <div className="grid h-12 w-12 place-items-center rounded-2xl bg-slate-900 text-sm font-semibold text-white">
                  {getInitials(activeWorkspace?.name)}
                </div>
                <div>
                  <p className="section-caption">Tableaux de l&apos;espace actif</p>
                  <h2 className="section-title mt-2">
                    {activeWorkspace?.name ?? "Aucun espace selectionne"}
                  </h2>
                  <p className="section-subtitle">
                    Les controles et les cartes ont ete espaces pour rendre la lecture plus nette,
                    surtout quand la liste grandit.
                  </p>
                </div>
              </div>

              <button
                className="secondary-btn inline-flex items-center gap-2 px-4 py-2.5 text-sm"
                onClick={exportBoardsCsv}
                type="button"
              >
                <Download size={14} /> Export CSV
              </button>
            </div>

            <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <div className="section-kpi-card p-5">
                <span className="section-kpi-icon">
                  <LayoutGrid size={16} />
                </span>
                <p className="mt-4 text-3xl font-semibold text-slate-950">{visibleBoards.length}</p>
                <p className="mt-1 text-sm muted-copy">tableaux visibles actuellement</p>
              </div>
              <div className="section-kpi-card p-5">
                <span className="section-kpi-icon">
                  <Users size={16} />
                </span>
                <p className="mt-4 text-3xl font-semibold text-slate-950">{totalMembers}</p>
                <p className="mt-1 text-sm muted-copy">membre(s) associe(s) a ces tableaux</p>
              </div>
              <div className="section-kpi-card p-5">
                <span className="section-kpi-icon">
                  <Github size={16} />
                </span>
                <p className="mt-4 text-3xl font-semibold text-slate-950">{githubBoardsCount}</p>
                <p className="mt-1 text-sm muted-copy">tableaux relies a GitHub</p>
              </div>
              <div className="section-kpi-card p-5">
                <span className="section-kpi-icon">
                  <Clock3 size={16} />
                </span>
                <p className="mt-4 text-lg font-semibold text-slate-950">
                  {latestWorkspaceBoard ? formatUpdatedAt(latestWorkspaceBoard.updatedAt) : "Aucune activite"}
                </p>
                <p className="mt-1 text-sm muted-copy">dernier mouvement detecte</p>
              </div>
            </div>

            <div className="mt-6 grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.95fr)]">
              <div className="surface-panel rounded-[1.4rem] p-5">
                <div className="flex items-start gap-3">
                  <span className="section-kpi-icon">
                    <SlidersHorizontal size={16} />
                  </span>
                  <div>
                    <p className="section-caption">Reglage de la vue</p>
                    <p className="mt-2 text-sm leading-6 muted-copy">
                      La recherche principale reste dans la barre du haut. Ici, tu affines
                      l&apos;affichage par role et par mode de tri.
                    </p>
                  </div>
                </div>

                <div className="mt-5 grid gap-4 md:grid-cols-2">
                  <label className="space-y-2">
                    <span className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
                      Role affiche
                    </span>
                    <select
                      className="soft-input min-h-[3.4rem]"
                      onChange={(event) => setRoleFilter(event.target.value as BoardRoleFilter)}
                      value={roleFilter}
                    >
                      <option value="ALL">Tous les roles</option>
                      <option value="OWNER">Owner</option>
                      <option value="ADMIN">Admin</option>
                      <option value="MEMBER">Member</option>
                      <option value="VIEWER">Viewer</option>
                    </select>
                  </label>

                  <label className="space-y-2">
                    <span className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
                      Tri principal
                    </span>
                    <select
                      className="soft-input min-h-[3.4rem]"
                      onChange={(event) => setSortMode(event.target.value as BoardSortMode)}
                      value={sortMode}
                    >
                      <option value="UPDATED_DESC">Activite recente</option>
                      <option value="TITLE_ASC">Titre</option>
                      <option value="MEMBERS_DESC">Membres</option>
                      <option value="LISTS_DESC">Listes</option>
                    </select>
                  </label>
                </div>
              </div>

              <div className="surface-muted rounded-[1.4rem] p-5">
                <p className="section-caption">Etat de la vue</p>
                <div className="mt-4 space-y-3">
                  <div className="section-kpi-card p-4">
                    <p className="text-sm font-semibold text-slate-900">{activeBoardFilters}</p>
                    <p className="mt-1 text-sm muted-copy">
                      Role: {activeRoleLabel} · Tri: {activeSortLabel}
                    </p>
                    <p className="mt-3 text-sm muted-copy">
                      {deferredBoardQuery.trim()
                        ? `Recherche: "${deferredBoardQuery.trim()}"`
                        : "Aucune recherche saisie dans la barre principale."}
                    </p>
                    <p className="mt-2 text-sm muted-copy">
                      {hiddenBoardsCount > 0
                        ? `${hiddenBoardsCount} tableau(x) masques par les filtres en cours.`
                        : "Tous les tableaux de l'espace restent visibles."}
                    </p>
                  </div>

                  {boardActionError ? (
                    <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
                      {boardActionError}
                    </p>
                  ) : null}
                  {boardActionInfo ? (
                    <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">
                      {boardActionInfo}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>

            {loadingBoards ? (
              <div className="surface-panel mt-6 rounded-[1.4rem] px-5 py-7 text-sm muted-copy">
                Chargement des tableaux...
              </div>
            ) : (
              <div className="mt-6 grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
                {visibleBoards.map((board) => {
                  const canDelete = getMembershipBaseRole(board) === "OWNER";

                  return (
                    <article className="board-tile overflow-hidden shadow-sm" key={board.id}>
                      <div
                        className="relative h-32 border-b border-slate-200"
                        style={getBoardCoverStyle({
                          coverId: board.coverId,
                          coverImageUrl: board.coverImageUrl,
                          seed: board.title + board.id
                        })}
                      >
                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/35 via-slate-950/10 to-transparent px-4 py-4">
                          <p className="text-xs font-medium uppercase tracking-[0.14em] text-white/90">
                            Maj {formatUpdatedAt(board.updatedAt)}
                          </p>
                        </div>
                        <button
                          className="absolute right-3 top-3 rounded-xl bg-white/92 px-3 py-1.5 text-[11px] font-medium text-slate-700 shadow-sm transition hover:bg-white disabled:opacity-50"
                          disabled={!canDelete || deletingBoardId === board.id}
                          onClick={() => void deleteBoard(board)}
                          type="button"
                        >
                          {deletingBoardId === board.id ? "Suppression..." : "Supprimer"}
                        </button>
                      </div>

                      <Link className="flex h-full flex-col p-5" href={`/boards/${board.id}`}>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="badge-pill">{getMembershipLabel(board)}</span>
                          {board.githubEnabled ? <span className="badge-pill">GitHub</span> : null}
                        </div>

                        <div className="mt-4">
                          <h3 className="text-xl font-semibold text-slate-900">{board.title}</h3>
                          <p className="mt-2 min-h-[4.5rem] line-clamp-3 text-sm leading-6 muted-copy">
                            {board.description ?? "Aucune description"}
                          </p>
                        </div>

                        <div className="mt-5 grid gap-3 sm:grid-cols-2">
                          <div className="surface-muted rounded-[1rem] p-3">
                            <p className="text-xs uppercase tracking-[0.12em] text-slate-500">
                              Listes
                            </p>
                            <p className="mt-2 text-lg font-semibold text-slate-900">
                              {board._count.lists}
                            </p>
                          </div>
                          <div className="surface-muted rounded-[1rem] p-3">
                            <p className="text-xs uppercase tracking-[0.12em] text-slate-500">
                              Membres
                            </p>
                            <p className="mt-2 text-lg font-semibold text-slate-900">
                              {board._count.members}
                            </p>
                          </div>
                        </div>

                        {board.githubEnabled ? (
                          <p className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-sky-700">
                            <Github size={14} />
                            {board.githubRepository ?? "Integration GitHub active"}
                          </p>
                        ) : null}

                        <div className="mt-auto flex items-center justify-between pt-6 text-sm font-semibold text-slate-700">
                          <span>Ouvrir le tableau</span>
                          <ArrowRight size={16} />
                        </div>
                      </Link>
                    </article>
                  );
                })}

                <button
                  className="board-tile grid min-h-[21rem] place-items-center border-dashed border-slate-300 p-6 text-center"
                  onClick={openCreateBoardPanel}
                  type="button"
                >
                  <div className="max-w-xs">
                    <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-slate-100 text-slate-700">
                      <Plus size={22} />
                    </span>
                    <p className="mt-5 text-xl font-semibold text-slate-800">Creer un tableau</p>
                    <p className="mt-2 text-sm leading-6 text-slate-500">
                      Ajoute un nouveau tableau dans cet espace avec une carte plus large et plus
                      lisible tout de suite.
                    </p>
                  </div>
                </button>
              </div>
            )}

            {!loadingBoards && visibleBoards.length === 0 ? (
              <div className="surface-panel mt-5 rounded-[1.4rem] px-5 py-6 text-sm muted-copy">
                Aucun tableau ne correspond a tes filtres dans cet espace.
              </div>
            ) : null}
          </section>

          <section className="management-section p-5 md:p-7" id="templates">
            <div className="section-heading-row">
              <div>
                <p className="section-caption">Modeles</p>
                <h2 className="section-title mt-2">Demarrage rapide pour un tableau</h2>
                <p className="section-subtitle">
                  Des points de depart visuels plus ouverts pour lancer vite un nouveau board sans
                  repartir de zero.
                </p>
              </div>
              <span className="badge-pill">
                <Sparkles size={13} /> 3 modeles
              </span>
            </div>

            <div className="mt-6 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {boardTemplates.map((template) => (
                <button
                  className="board-tile overflow-hidden text-left"
                  key={template.id}
                  onClick={() => applyTemplate(template.id)}
                  type="button"
                >
                  <div
                    className="relative h-32 border-b border-slate-200"
                    style={{ backgroundImage: template.accent }}
                  >
                    <span className="absolute bottom-4 right-4 rounded-full bg-slate-950 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-white">
                      Modele
                    </span>
                  </div>
                  <div className="flex h-full flex-col p-5">
                    <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
                      {template.label}
                    </p>
                    <p className="mt-3 text-xl font-semibold text-slate-900">{template.title}</p>
                    <p className="mt-2 text-sm leading-6 muted-copy">{template.description}</p>
                    <span className="mt-auto inline-flex items-center gap-2 pt-6 text-sm font-semibold text-slate-700">
                      Utiliser ce modele
                      <ArrowRight size={15} />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>

          {showCreateWorkspacePanel ? (
            <section className="surface-panel rounded-[1.5rem] p-5 md:p-6" ref={createWorkspaceRef}>
              <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                    Nouvel espace
                  </p>
                  <h2 className="mt-2 text-2xl font-semibold text-slate-950">
                    Creer un espace de travail
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Quota actuel: {planLabel} = {workspaceLimitLabel}.
                  </p>
                </div>
                <button
                  className="secondary-btn px-3 py-2 text-sm"
                  onClick={() => setShowCreateWorkspacePanel(false)}
                  type="button"
                >
                  Fermer
                </button>
              </div>

              <form className="mt-5 space-y-4" onSubmit={createWorkspace}>
                <div className="grid gap-4 md:grid-cols-2">
                  <label className="space-y-1.5">
                    <span className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">
                      Nom de l&apos;espace
                    </span>
                    <input
                      className="soft-input"
                      onChange={(event) => setWorkspaceName(event.target.value)}
                      placeholder="Ex: Produit, Marketing, Clients"
                      required
                      value={workspaceName}
                    />
                  </label>
                  <label className="space-y-1.5">
                    <span className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">
                      Description
                    </span>
                    <input
                      className="soft-input"
                      onChange={(event) => setWorkspaceDescription(event.target.value)}
                      placeholder="Contexte et perimetre de l'espace"
                      value={workspaceDescription}
                    />
                  </label>
                </div>

                <div className="flex justify-end">
                  <button
                    className="primary-btn inline-flex items-center gap-2 px-4 py-2.5 text-sm"
                    disabled={creatingWorkspace || !canCreateWorkspace}
                    type="submit"
                  >
                    <Plus size={16} />
                    {creatingWorkspace ? "Creation..." : "Creer l'espace"}
                  </button>
                </div>
              </form>
            </section>
          ) : null}

          {showCreateBoardPanel ? (
            <section className="surface-panel rounded-[1.5rem] p-5 md:p-6" ref={createBoardRef}>
              <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                    Nouveau tableau
                  </p>
                  <h2 className="mt-2 text-2xl font-semibold text-slate-950">
                    Creer un tableau dans {activeWorkspace?.name ?? "cet espace"}
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Le tableau sera ajoute a l&apos;espace actif.
                  </p>
                </div>
                <button
                  className="secondary-btn px-3 py-2 text-sm"
                  onClick={() => setShowCreateBoardPanel(false)}
                  type="button"
                >
                  Fermer
                </button>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                {boardTemplates.map((template) => (
                  <button
                    className="secondary-btn px-3 py-1.5 text-xs uppercase tracking-[0.08em]"
                    key={template.id}
                    onClick={() => applyTemplate(template.id)}
                    type="button"
                  >
                    {template.label}
                  </button>
                ))}
              </div>

              <form className="mt-5 space-y-4" onSubmit={createBoard}>
                <div className="grid gap-4 md:grid-cols-2">
                  <label className="space-y-1.5">
                    <span className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">
                      Nom du tableau
                    </span>
                    <input
                      className="soft-input"
                      onChange={(event) => setTitle(event.target.value)}
                      placeholder="Ex: Roadmap Produit"
                      required
                      value={title}
                    />
                  </label>
                  <label className="space-y-1.5">
                    <span className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">
                      Description
                    </span>
                    <input
                      className="soft-input"
                      onChange={(event) => setDescription(event.target.value)}
                      placeholder="Contexte et objectif du tableau"
                      value={description}
                    />
                  </label>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
                    <div className="lg:w-72">
                      <p className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">
                        Fond du tableau
                      </p>
                      <div
                        className="mt-3 overflow-hidden rounded-2xl border border-slate-200"
                        style={getBoardCoverStyle({
                          coverId: coverImageUrl.trim() ? null : coverPresetId,
                          coverImageUrl: coverImageUrl.trim() || null,
                          seed: title.trim() || "preview"
                        })}
                      >
                        <div className="flex h-28 items-end bg-gradient-to-t from-slate-950/30 via-transparent to-transparent p-3">
                          <p className="text-sm font-semibold text-white">
                            {title.trim() || "Apercu du tableau"}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="min-w-0 flex-1 space-y-3">
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {boardCoverPresets.map((preset) => {
                          const isActive = coverPresetId === preset.id && !coverImageUrl.trim();

                          return (
                            <button
                              className={`overflow-hidden rounded-xl border transition ${
                                isActive
                                  ? "border-sky-400 ring-2 ring-sky-200"
                                  : "border-slate-200 hover:border-slate-300"
                              }`}
                              key={preset.id}
                              onClick={() => {
                                setCoverPresetId(preset.id);
                                setCoverImageUrl("");
                              }}
                              type="button"
                            >
                              <div
                                className="h-14"
                                style={getBoardCoverStyle({ coverId: preset.id, seed: preset.id })}
                              />
                              <div className="px-2 py-1 text-[11px] font-medium text-slate-700">
                                {preset.label}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      <label className="space-y-1.5">
                        <span className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">
                          Ou utiliser une image
                        </span>
                        <input
                          className="soft-input"
                          onChange={(event) => setCoverImageUrl(event.target.value)}
                          placeholder="https://..."
                          type="url"
                          value={coverImageUrl}
                        />
                      </label>

                      <button
                        className="secondary-btn px-3 py-2 text-sm"
                        onClick={() => {
                          setCoverImageUrl("");
                          setCoverPresetId("sunrise");
                        }}
                        type="button"
                      >
                        Reinitialiser le fond
                      </button>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  {hasGithubAccess ? (
                    <>
                      <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700">
                        <input
                          checked={githubEnabled}
                          onChange={(event) => setGithubEnabled(event.target.checked)}
                          type="checkbox"
                        />
                        Activer la synchronisation GitHub
                      </label>
                      {githubEnabled ? (
                        <div className="mt-3 space-y-1.5">
                          <span className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">
                            Repository
                          </span>
                          <input
                            className="soft-input md:max-w-md"
                            onChange={(event) => setGithubRepository(event.target.value)}
                            pattern="^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$"
                            placeholder="owner/repository"
                            required
                            value={githubRepository}
                          />
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 inline-flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white">
                          <LockKeyhole size={16} />
                        </span>
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            Synchronisation GitHub verrouillee
                          </p>
                          <p className="mt-1 text-sm text-slate-600">
                            Passe au plan Pro pour activer l&apos;option GitHub.
                          </p>
                        </div>
                      </div>
                      <button
                        className="secondary-btn px-4 py-2 text-sm"
                        disabled={billingBusy !== null}
                        onClick={() => void startCheckout()}
                        type="button"
                      >
                        Debloquer GitHub
                      </button>
                    </div>
                  )}
                </div>

                {createError ? <p className="text-sm font-medium text-rose-600">{createError}</p> : null}
                {createInfo ? (
                  <p className="text-sm font-medium text-emerald-700">{createInfo}</p>
                ) : null}

                <div className="flex justify-end">
                  <button
                    className="primary-btn inline-flex items-center gap-2 px-4 py-2.5 text-sm"
                    disabled={creatingBoard || !activeWorkspace}
                    type="submit"
                  >
                    <Plus size={16} />
                    {creatingBoard ? "Creation..." : "Creer le tableau"}
                  </button>
                </div>
              </form>
            </section>
          ) : null}
        </div>
      </CloudShell>
    </ProtectedView>
  );
}
