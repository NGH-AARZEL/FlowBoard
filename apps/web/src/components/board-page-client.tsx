"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import {
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import {
  ArrowLeft,
  Filter,
  Github,
  LockKeyhole,
  Palette,
  Shield,
  SlidersHorizontal,
  Tags,
  UserPlus,
  Users,
  X
} from "lucide-react";
import { CloudShell } from "@/components/cloud-shell";
import { KanbanBoard } from "@/components/kanban-board";
import { ProtectedView } from "@/components/protected-view";
import { apiClient } from "@/lib/api-client";
import { boardCoverPresets, getBoardCoverStyle } from "@/lib/board-cover";
import type { Activity, Board, BoardPermissionSet } from "@/lib/types";
import { useAuthStore } from "@/store/auth.store";

interface BoardPageClientProps {
  boardId: string;
}

type AssignableDefaultRole = "VIEWER" | "MEMBER" | "ADMIN";
type AssignableBaseRole = AssignableDefaultRole;
type RoleTargetValue = `role:${AssignableDefaultRole}` | `custom:${string}`;

const defaultRoleTargetOptions: Array<{ value: RoleTargetValue; label: string }> = [
  { value: "role:VIEWER", label: "Viewer" },
  { value: "role:MEMBER", label: "Member" },
  { value: "role:ADMIN", label: "Admin" }
];

const emptyPermissionDraft: BoardPermissionSet = {
  canManageBoardSettings: false,
  canManageMembers: false,
  canManageRoles: false,
  canManageLists: false,
  canManageCards: false,
  canManageLabels: false,
  canManageGithub: false,
  canDeleteBoard: false
};

const customPermissionLabels: Array<{ key: keyof BoardPermissionSet; label: string }> = [
  { key: "canManageBoardSettings", label: "Modifier les reglages board" },
  { key: "canManageMembers", label: "Gerer membres" },
  { key: "canManageRoles", label: "Gerer roles custom" },
  { key: "canManageLists", label: "Gerer listes" },
  { key: "canManageCards", label: "Gerer cartes" },
  { key: "canManageLabels", label: "Gerer labels" },
  { key: "canManageGithub", label: "Gerer synchronisation GitHub" },
  { key: "canDeleteBoard", label: "Supprimer board" }
];

const parseRoleTarget = (target: string): { role?: AssignableDefaultRole; customRoleId?: string } => {
  if (target.startsWith("custom:")) {
    const customRoleId = target.slice("custom:".length);
    return customRoleId ? { customRoleId } : {};
  }

  if (target.startsWith("role:")) {
    const role = target.slice("role:".length) as AssignableDefaultRole;
    return { role };
  }

  return {};
};

const memberRoleTargetValue = (member: Board["members"][number]): RoleTargetValue => {
  if (member.customRoleId) {
    return `custom:${member.customRoleId}`;
  }

  const baseRole: AssignableDefaultRole =
    member.role === "ADMIN" || member.role === "VIEWER" ? member.role : "MEMBER";
  return `role:${baseRole}`;
};

const memberRoleLabel = (member: Board["members"][number]) => {
  if (member.customRole) {
    return `${member.customRole.name} (${member.customRole.baseRole})`;
  }

  return member.role;
};

const isSensitiveCustomRole = (role: Board["customRoles"][number]) => {
  return (
    role.baseRole === "ADMIN" ||
    role.canManageBoardSettings ||
    role.canManageMembers ||
    role.canManageRoles ||
    role.canManageGithub ||
    role.canDeleteBoard
  );
};

const NotificationsPopover = dynamic(
  () => import("@/components/notifications-popover").then((mod) => mod.NotificationsPopover),
  {
    loading: () => <div aria-hidden className="h-10 w-10 rounded-full bg-white/70 shadow-sm" />
  }
);

const ActivityFeed = dynamic(
  () => import("@/components/activity-feed").then((mod) => mod.ActivityFeed),
  {
    loading: () => (
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="h-5 w-28 animate-pulse rounded-full bg-slate-200" />
        <div className="mt-4 space-y-3">
          <div className="h-16 animate-pulse rounded-2xl bg-slate-100" />
          <div className="h-16 animate-pulse rounded-2xl bg-slate-100" />
        </div>
      </section>
    )
  }
);

const CardModal = dynamic(
  () => import("@/components/card-modal").then((mod) => mod.CardModal),
  {
    loading: () => null
  }
);

export function BoardPageClient({ boardId }: BoardPageClientProps) {
  const { user } = useAuthStore();
  const [board, setBoard] = useState<Board | null>(null);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState("");
  const [memberFilter, setMemberFilter] = useState("");
  const [labelFilter, setLabelFilter] = useState("");
  const [matchingCardIds, setMatchingCardIds] = useState<Set<string> | null>(null);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRoleTarget, setInviteRoleTarget] = useState<RoleTargetValue>("role:MEMBER");
  const [menuOpen, setMenuOpen] = useState(false);
  const [syncingGithub, setSyncingGithub] = useState(false);
  const [menuMessage, setMenuMessage] = useState<string | null>(null);
  const [memberActionUserId, setMemberActionUserId] = useState<string | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [customRoleName, setCustomRoleName] = useState("");
  const [customRoleBaseRole, setCustomRoleBaseRole] = useState<AssignableBaseRole>("MEMBER");
  const [customRolePermissions, setCustomRolePermissions] =
    useState<BoardPermissionSet>(emptyPermissionDraft);
  const [creatingCustomRole, setCreatingCustomRole] = useState(false);
  const [deletingRoleId, setDeletingRoleId] = useState<string | null>(null);
  const [coverImageUrlDraft, setCoverImageUrlDraft] = useState("");
  const [updatingBoardAppearance, setUpdatingBoardAppearance] = useState(false);
  const hasGithubAccess = Boolean(user?.subscription.hasGithubAccess);
  const hasPremiumRolesAccess = Boolean(user?.subscription.hasGithubAccess);
  const deferredQuery = useDeferredValue(query);
  const canManageBoardSettings = Boolean(board?.myPermissions?.canManageBoardSettings);
  const canManageMembers = Boolean(board?.myPermissions?.canManageMembers);
  const canManageRoles = Boolean(board?.myPermissions?.canManageRoles);
  const canManageGithub = Boolean(board?.myPermissions?.canManageGithub);
  const canCreateCustomRoles = canManageRoles && hasPremiumRolesAccess;
  const isBoardOwner = useMemo(() => {
    if (!board || !user) {
      return false;
    }
    return board.members.some((member) => member.userId === user.id && member.role === "OWNER");
  }, [board, user]);
  const assignableDefaultRoles = useMemo(() => {
    return isBoardOwner
      ? defaultRoleTargetOptions
      : defaultRoleTargetOptions.filter((option) => option.value !== "role:ADMIN");
  }, [isBoardOwner]);
  const assignableCustomRoles = useMemo(() => {
    if (!board) {
      return [];
    }

    return isBoardOwner
      ? board.customRoles
      : board.customRoles.filter((role) => !isSensitiveCustomRole(role));
  }, [board, isBoardOwner]);

  const hasActiveFilters = Boolean(query.trim() || memberFilter || labelFilter);
  const totalCardsCount = useMemo(() => {
    if (!board) {
      return 0;
    }

    return board.lists.reduce((total, list) => total + list.cards.length, 0);
  }, [board]);

  const recentActivityCount = useMemo(() => {
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    return activities.filter((activity) => new Date(activity.createdAt).getTime() >= dayAgo).length;
  }, [activities]);

  const visibleCardsCount = matchingCardIds ? matchingCardIds.size : totalCardsCount;
  const menuSectionClass =
    "surface-muted rounded-[1.35rem] border border-white/70 bg-white/84 p-4 backdrop-blur md:p-5";
  const menuStatCardClass = "surface-panel rounded-[1.15rem] border border-white/70 bg-white/88 p-4";
  const menuQuickLinkClass =
    "surface-panel group rounded-[1.15rem] p-4 text-left transition duration-200 hover:-translate-y-0.5 hover:shadow-sm";
  const myAssignedCardsCount = useMemo(() => {
    if (!board || !user) {
      return 0;
    }

    return board.lists.reduce(
      (total, list) =>
        total + list.cards.filter((card) => card.assignees.some((assignee) => assignee.userId === user.id)).length,
      0
    );
  }, [board, user]);
  const sidebarContent = board ? (
    <div className="space-y-4">
      <section className="surface-panel rounded-[1.25rem] p-4">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Espace de travail</p>
        <p className="mt-2 text-sm font-semibold text-slate-900">{board.workspace.name}</p>
        {board.workspace.description ? (
          <p className="mt-1 text-sm text-slate-600">{board.workspace.description}</p>
        ) : null}
        <p className="mt-1 text-sm text-slate-600">
          Cet espace de travail contient les membres, les reglages et le tableau actuel.
        </p>
        <Link
          className="secondary-btn mt-3 inline-flex w-full items-center justify-center px-3 py-2 text-sm"
          href={`/boards?workspaceId=${board.workspaceId}`}
        >
          Voir tous les tableaux
        </Link>
      </section>

      <section className="surface-panel rounded-[1.25rem] p-4">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Tableau actif</p>
        <p className="mt-2 text-sm font-semibold text-slate-900">{board.title}</p>
        <p className="mt-1 text-sm text-slate-600">{board.description ?? "Aucune description"}</p>
      </section>

      <section className="surface-panel rounded-[1.25rem] p-4">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Apercu</p>
        <div className="mt-3 grid gap-2">
          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">
            <span>Listes</span>
            <strong>{board.lists.length}</strong>
          </div>
          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">
            <span>Cartes visibles</span>
            <strong>{visibleCardsCount}</strong>
          </div>
          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">
            <span>Membres</span>
            <strong>{board.members.length}</strong>
          </div>
        </div>
      </section>
    </div>
  ) : null;

  const BoardQuickMenu = ({
    onClose,
    className = ""
  }: {
    onClose?: () => void;
    className?: string;
  }) => {
    const filtersSectionRef = useRef<HTMLDivElement | null>(null);
    const inviteSectionRef = useRef<HTMLDivElement | null>(null);
    const membersSectionRef = useRef<HTMLDivElement | null>(null);
    const rolesSectionRef = useRef<HTMLDivElement | null>(null);
    const appearanceSectionRef = useRef<HTMLDivElement | null>(null);
    const githubSectionRef = useRef<HTMLDivElement | null>(null);

    if (!board) {
      return null;
    }

    const scrollToSection = (sectionRef: { current: HTMLDivElement | null }) => {
      sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    return (
      <aside
        className={`menu-panel max-h-full overflow-y-auto border border-white/80 bg-white/92 p-5 md:p-6 ${className}`}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="badge-pill">Pilotage</p>
            <h3 className="mt-3 text-2xl font-bold text-slate-900">Configuration rapide</h3>
            <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">
              Acces direct aux filtres, membres, roles, fond et GitHub, avec des blocs plus
              lisibles pour piloter le board sans te perdre.
            </p>
          </div>
          {onClose ? (
            <button
              className="secondary-btn shrink-0 rounded-full p-2"
              onClick={onClose}
              type="button"
            >
              <X size={15} />
            </button>
          ) : null}
        </div>

        {menuMessage ? (
          <p className="mt-4 rounded-[1.1rem] border border-slate-200 bg-slate-100 px-4 py-3 text-sm font-medium text-slate-700">
            {menuMessage}
          </p>
        ) : null}

        <div className="mt-5 rounded-[1.4rem] border border-slate-200 bg-white/92 p-4">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
            Apercu du panneau
          </p>
          <p className="mt-2 text-lg font-semibold text-slate-900">{board.title}</p>
          <p className="mt-1 text-sm leading-6 text-slate-500">
            {board.description ?? "Aucune description pour ce board."}
          </p>

          <div className="mt-4 grid gap-3 sm:grid-cols-3 xl:grid-cols-1">
            <div className={menuStatCardClass}>
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                Membres
              </p>
              <p className="mt-2 text-2xl font-bold text-slate-900">{board.members.length}</p>
            </div>
            <div className={menuStatCardClass}>
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                Roles
              </p>
              <p className="mt-2 text-2xl font-bold text-slate-900">{board.customRoles.length}</p>
            </div>
            <div className={menuStatCardClass}>
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                  Labels
                </p>
                <Tags className="text-slate-400" size={14} />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">{board.labels.length}</p>
            </div>
          </div>
        </div>

        <div className="mt-5">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
            Raccourcis
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
            <button className={menuQuickLinkClass} onClick={() => scrollToSection(filtersSectionRef)} type="button">
              <Filter className="text-slate-500" size={16} />
              <p className="mt-4 text-sm font-semibold text-slate-900">Filtres</p>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                Affiner la vue par membre ou par label.
              </p>
            </button>
            <button className={menuQuickLinkClass} onClick={() => scrollToSection(inviteSectionRef)} type="button">
              <UserPlus className="text-slate-500" size={16} />
              <p className="mt-4 text-sm font-semibold text-slate-900">Invitation</p>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                Ajouter rapidement un nouveau collaborateur.
              </p>
            </button>
            <button className={menuQuickLinkClass} onClick={() => scrollToSection(membersSectionRef)} type="button">
              <Users className="text-slate-500" size={16} />
              <p className="mt-4 text-sm font-semibold text-slate-900">Equipe</p>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                Modifier les acces et retirer un membre.
              </p>
            </button>
            <button className={menuQuickLinkClass} onClick={() => scrollToSection(rolesSectionRef)} type="button">
              <Shield className="text-slate-500" size={16} />
              <p className="mt-4 text-sm font-semibold text-slate-900">Roles</p>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                Gerer les roles par defaut et sur mesure.
              </p>
            </button>
            <button className={menuQuickLinkClass} onClick={() => scrollToSection(appearanceSectionRef)} type="button">
              <Palette className="text-slate-500" size={16} />
              <p className="mt-4 text-sm font-semibold text-slate-900">Fond</p>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                Changer le preset ou l&apos;image du board.
              </p>
            </button>
            <button className={menuQuickLinkClass} onClick={() => scrollToSection(githubSectionRef)} type="button">
              <Github className="text-slate-500" size={16} />
              <p className="mt-4 text-sm font-semibold text-slate-900">GitHub</p>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                Verifier la sync et les restrictions de plan.
              </p>
            </button>
          </div>
        </div>

        <div className={`${menuSectionClass} mt-5 space-y-3`} ref={filtersSectionRef}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
                Filtres
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Isole les cartes par membre ou par label.
              </p>
            </div>
            <button
              className="secondary-btn px-3 py-1.5 text-[11px]"
              disabled={!hasActiveFilters}
              onClick={resetFilters}
              type="button"
            >
              Reset
            </button>
          </div>
          <div className="grid gap-3">
            <select
              className="soft-input min-h-[3.25rem]"
              onChange={(event) => setMemberFilter(event.target.value)}
              value={memberFilter}
            >
              <option value="">Filtre membre</option>
              {board.members.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {member.user.name}
                </option>
              ))}
            </select>

            <select
              className="soft-input min-h-[3.25rem]"
              onChange={(event) => setLabelFilter(event.target.value)}
              value={labelFilter}
            >
              <option value="">Filtre label</option>
              {board.labels.map((label) => (
                <option key={label.id} value={label.id}>
                  {label.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className={`${menuSectionClass} mt-4`} ref={inviteSectionRef}>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
            Invitation membre
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Ajoute rapidement un collaborateur sur ce board.
          </p>
          {canManageMembers ? (
            <div className="mt-4 space-y-3">
              <input
                className="soft-input min-h-[3.25rem]"
                onChange={(event) => setInviteEmail(event.target.value)}
                placeholder="Inviter (email)"
                value={inviteEmail}
              />
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] xl:grid-cols-1">
                <select
                  className="soft-input min-h-[3.25rem]"
                  onChange={(event) => setInviteRoleTarget(event.target.value as RoleTargetValue)}
                  value={inviteRoleTarget}
                >
                  {assignableDefaultRoles.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                  {assignableCustomRoles.map((role) => (
                    <option key={role.id} value={`custom:${role.id}` as RoleTargetValue}>
                      {role.name} ({role.baseRole})
                    </option>
                  ))}
                </select>
                <button
                  className="primary-btn inline-flex items-center justify-center gap-1 px-4 py-3 text-sm"
                  disabled={inviteBusy}
                  onClick={() => void inviteMember()}
                  type="button"
                >
                  <Users size={14} /> {inviteBusy ? "Invitation..." : "Inviter"}
                </button>
              </div>
            </div>
          ) : (
            <p className="mt-3 text-xs text-slate-500">
              Permission requise: gestion des membres.
            </p>
          )}
        </div>

        <div className={`${menuSectionClass} mt-4`} ref={membersSectionRef}>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
            Equipe et acces
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Change les droits ou retire un acces sans quitter le tableau.
          </p>
          <div className="mt-4 max-h-72 space-y-3 overflow-y-auto pr-1">
            {board.members.map((member) => {
              const isSelf = member.userId === user?.id;
              const isOwner = member.role === "OWNER";
              const memberCustomRole = member.customRoleId
                ? board.customRoles.find((role) => role.id === member.customRoleId) ?? null
                : null;
              const isPrivilegedMember =
                member.role === "ADMIN" ||
                (memberCustomRole ? isSensitiveCustomRole(memberCustomRole) : false);
              const memberBusy = memberActionUserId === member.userId;
              const canEditMember =
                canManageMembers &&
                !isSelf &&
                !isOwner &&
                (isBoardOwner || !isPrivilegedMember);

              return (
                <div
                  className="rounded-[1.05rem] border border-slate-200 bg-white/88 p-3.5"
                  key={member.userId}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-800">
                        {member.user.name}
                      </p>
                      <p className="mt-1 truncate text-xs text-slate-500">
                        {memberRoleLabel(member)}
                      </p>
                    </div>
                    {canEditMember ? (
                      <button
                        className="secondary-btn px-3 py-1.5 text-[11px]"
                        disabled={memberBusy}
                        onClick={() => void removeMember(member.userId, member.user.name)}
                        type="button"
                      >
                        Retirer
                      </button>
                    ) : null}
                  </div>

                  {canEditMember ? (
                    <select
                      className="soft-input mt-3 min-h-[3rem] text-sm"
                      disabled={memberBusy}
                      onChange={(event) =>
                        void changeMemberRole(member.userId, event.target.value as RoleTargetValue)
                      }
                      value={memberRoleTargetValue(member)}
                    >
                      {assignableDefaultRoles.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                      {assignableCustomRoles.map((role) => (
                        <option key={role.id} value={`custom:${role.id}` as RoleTargetValue}>
                          {role.name} ({role.baseRole})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="mt-3 text-xs text-slate-500">
                      Edition non autorisee pour ce membre.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className={`${menuSectionClass} mt-4`} ref={rolesSectionRef}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
                Roles personnalises
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Creation reservee aux plans Pro et Team actifs.
              </p>
            </div>
            <span className="badge-pill">{board.customRoles.length} role(s)</span>
          </div>
          {canManageRoles ? (
            <div className="mt-4 space-y-4">
              <div className="space-y-1.5">
                {board.customRoles.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    Aucun role personnalise pour le moment.
                  </p>
                ) : null}
                {board.customRoles.map((role) => (
                  <div
                    className="flex items-start justify-between gap-3 rounded-[1rem] border border-slate-200 bg-white/88 px-3 py-3 text-sm"
                    key={role.id}
                  >
                    <p className="font-medium leading-6 text-slate-700">
                      {role.name} ({role.baseRole}){" "}
                      {role._count ? `- ${role._count.members} membre(s)` : ""}
                    </p>
                    <button
                      className="secondary-btn px-3 py-1.5 text-[11px]"
                      disabled={deletingRoleId === role.id}
                      onClick={() => void deleteCustomRole(role.id, role.name)}
                      type="button"
                    >
                      {deletingRoleId === role.id ? "Suppression..." : "Supprimer"}
                    </button>
                  </div>
                ))}
              </div>

              {canCreateCustomRoles ? (
                <>
                  <input
                    className="soft-input min-h-[3.25rem]"
                    onChange={(event) => setCustomRoleName(event.target.value)}
                    placeholder="Nom du role (ex: QA, Ops, Product)"
                    value={customRoleName}
                  />
                  <select
                    className="soft-input min-h-[3.25rem]"
                    onChange={(event) =>
                      setCustomRoleBaseRole(event.target.value as AssignableBaseRole)
                    }
                    value={customRoleBaseRole}
                  >
                    <option value="VIEWER">Base Viewer</option>
                    <option value="MEMBER">Base Member</option>
                    <option value="ADMIN">Base Admin</option>
                  </select>
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-1">
                    {customPermissionLabels.map((entry) => (
                      <label
                        className="inline-flex items-center gap-2 rounded-[0.95rem] border border-slate-200 bg-white/84 px-3 py-2 text-xs text-slate-700"
                        key={entry.key}
                      >
                        <input
                          checked={customRolePermissions[entry.key]}
                          onChange={() => toggleCustomPermission(entry.key)}
                          type="checkbox"
                        />
                        {entry.label}
                      </label>
                    ))}
                  </div>
                  <button
                    className="primary-btn w-full px-4 py-3 text-sm"
                    disabled={creatingCustomRole}
                    onClick={() => void createCustomRole()}
                    type="button"
                  >
                    {creatingCustomRole ? "Creation..." : "Creer role personnalise"}
                  </button>
                </>
              ) : (
                <div className="rounded-[1.1rem] border border-slate-200 bg-white/75 p-4">
                  <p className="text-sm font-semibold text-slate-800">
                    Creation verrouillee sur le plan Free
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Passe au plan Pro ou Team pour definir des roles sur mesure.
                  </p>
                  <Link
                    className="secondary-btn mt-3 inline-flex w-full items-center justify-center px-3 py-2 text-sm"
                    href="/pricing"
                  >
                    Voir les abonnements
                  </Link>
                </div>
              )}
            </div>
          ) : (
            <p className="mt-3 text-xs text-slate-500">
              Permission requise: gestion des roles.
            </p>
          )}
        </div>

        <div className={`${menuSectionClass} mt-4`} ref={appearanceSectionRef}>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
            Fond du board
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Personnalise rapidement le tableau avec un preset ou une image.
          </p>
          {canManageBoardSettings ? (
            <div className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                {boardCoverPresets.map((preset) => {
                  const isActive = board.coverId === preset.id && !board.coverImageUrl;

                  return (
                    <button
                      className={`overflow-hidden rounded-xl border transition ${
                        isActive
                          ? "border-sky-400 ring-2 ring-sky-200"
                          : "border-slate-200 hover:border-slate-300"
                      }`}
                      key={preset.id}
                      onClick={() => void updateBoardCover({ presetId: preset.id, imageUrl: null })}
                      type="button"
                    >
                      <div className="h-20" style={getBoardCoverStyle({ coverId: preset.id })} />
                      <div className="px-3 py-2 text-xs font-medium text-slate-700">
                        {preset.label}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2">
                <input
                  className="soft-input min-h-[3.25rem]"
                  onChange={(event) => setCoverImageUrlDraft(event.target.value)}
                  placeholder="URL d'image de fond"
                  value={coverImageUrlDraft}
                />
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] xl:grid-cols-1">
                  <button
                    className="secondary-btn flex-1 px-4 py-3 text-sm"
                    disabled={updatingBoardAppearance || !coverImageUrlDraft.trim()}
                    onClick={() =>
                      void updateBoardCover({
                        imageUrl: coverImageUrlDraft.trim(),
                        presetId: null
                      })
                    }
                    type="button"
                  >
                    Appliquer l&apos;image
                  </button>
                  <button
                    className="secondary-btn px-4 py-3 text-sm"
                    disabled={updatingBoardAppearance}
                    onClick={() => void updateBoardCover({ presetId: null, imageUrl: null })}
                    type="button"
                  >
                    Retirer
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <p className="mt-3 text-xs text-slate-500">
              Permission requise: reglages du board.
            </p>
          )}
        </div>

        <div className={`${menuSectionClass} mt-4`} ref={githubSectionRef}>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
            GitHub et automatisation
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Lance la synchronisation ou verifie les restrictions de plan.
          </p>
          {hasGithubAccess && canManageGithub && board.githubEnabled ? (
            <button
              className="primary-btn mb-2 mt-4 w-full px-4 py-3 text-sm"
              disabled={syncingGithub}
              onClick={() => void syncGithub()}
              type="button"
            >
              {syncingGithub ? "Synchronisation..." : "Synchroniser GitHub (issues + notes)"}
            </button>
          ) : hasGithubAccess && !canManageGithub ? (
            <p className="mb-2 mt-3 text-xs text-slate-500">
              Permission manquante pour lancer la synchronisation GitHub.
            </p>
          ) : !hasGithubAccess ? (
            <p className="mb-2 mt-3 text-xs text-slate-500">
              Plan Pro ou Team requis pour voir et lancer la synchronisation GitHub.
            </p>
          ) : (
            <p className="mb-2 mt-3 text-xs text-slate-500">
              Active GitHub sur ce board depuis la page Boards pour synchroniser les issues.
            </p>
          )}

          <button
            className="secondary-btn mt-3 w-full px-4 py-3 text-sm"
            onClick={resetFilters}
            type="button"
          >
            Reinitialiser les filtres
          </button>
        </div>
      </aside>
    );
  };

  const loadBoard = useCallback(async () => {
    const response = await apiClient.get<{ board: Board }>(`/boards/${boardId}`);
    setBoard(response.board);
  }, [boardId]);

  const loadActivities = useCallback(async () => {
    const response = await apiClient.get<{ activities: Activity[] }>(`/boards/${boardId}/activities?limit=60`);
    setActivities(response.activities);
  }, [boardId]);

  const reloadAll = useCallback(async (options?: { silent?: boolean }) => {
    const silent = options?.silent ?? false;
    if (silent) {
      setRefreshing(true);
    } else {
      setLoadingInitial(true);
    }
    try {
      await Promise.all([loadBoard(), loadActivities()]);
    } finally {
      if (silent) {
        setRefreshing(false);
      } else {
        setLoadingInitial(false);
      }
    }
  }, [loadActivities, loadBoard]);

  useEffect(() => {
    void reloadAll();
  }, [reloadAll]);

  useEffect(() => {
    const hasFilters = deferredQuery.trim() || memberFilter || labelFilter;
    if (!hasFilters) {
      startTransition(() => {
        setMatchingCardIds(null);
      });
      return;
    }

    const controller = new AbortController();
    const timeoutId = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          boardId,
          query: deferredQuery
        });

        if (memberFilter) {
          params.set("memberId", memberFilter);
        }
        if (labelFilter) {
          params.set("labelId", labelFilter);
        }

        const response = await apiClient.get<{ cards: Array<{ id: string }> }>(
          `/cards/search?${params.toString()}`,
          { signal: controller.signal }
        );
        startTransition(() => {
          setMatchingCardIds(new Set(response.cards.map((card) => card.id)));
        });
      } catch (error) {
        if (controller.signal.aborted || (error instanceof Error && error.name === "AbortError")) {
          return;
        }

        startTransition(() => {
          setMatchingCardIds(new Set());
        });
      }
    }, 220);

    return () => {
      controller.abort();
      window.clearTimeout(timeoutId);
    };
  }, [boardId, deferredQuery, labelFilter, memberFilter]);

  const selectedCard = useMemo(() => {
    if (!board || !selectedCardId) {
      return null;
    }

    for (const list of board.lists) {
      const found = list.cards.find((card) => card.id === selectedCardId);
      if (found) {
        return found;
      }
    }

    return null;
  }, [board, selectedCardId]);

  useEffect(() => {
    if (selectedCardId && !selectedCard) {
      setSelectedCardId(null);
    }
  }, [selectedCard, selectedCardId]);

  useEffect(() => {
    if (!board) {
      return;
    }

    const allowedTargets = new Set<string>([
      ...assignableDefaultRoles.map((option) => option.value),
      ...assignableCustomRoles.map((role) => `custom:${role.id}`)
    ]);

    if (!allowedTargets.has(inviteRoleTarget)) {
      setInviteRoleTarget("role:MEMBER");
    }
  }, [assignableCustomRoles, assignableDefaultRoles, board, inviteRoleTarget]);

  useEffect(() => {
    setCoverImageUrlDraft(board?.coverImageUrl ?? "");
  }, [board?.coverImageUrl]);

  const inviteMember = async () => {
    if (!inviteEmail.trim()) {
      return;
    }

    setInviteBusy(true);
    setMenuMessage(null);
    try {
      const rolePayload = parseRoleTarget(inviteRoleTarget);
      const response = await apiClient.post<{ inviteMailWarning?: string | null }>(
        `/boards/${boardId}/invite`,
        {
          email: inviteEmail,
          ...rolePayload
        }
      );

      setInviteEmail("");
      setMenuMessage(response.inviteMailWarning ?? "Invitation envoyee.");
      if (!response.inviteMailWarning) {
        setMenuOpen(false);
      }
      await reloadAll({ silent: true });
    } catch (error) {
      setMenuMessage(error instanceof Error ? error.message : "Impossible d'inviter ce membre.");
    } finally {
      setInviteBusy(false);
    }
  };

  const changeMemberRole = async (memberId: string, roleTarget: RoleTargetValue) => {
    setMemberActionUserId(memberId);
    setMenuMessage(null);
    try {
      const rolePayload = parseRoleTarget(roleTarget);
      await apiClient.patch(`/boards/${boardId}/members/${memberId}`, rolePayload);
      setMenuMessage("Role membre mis a jour.");
      await reloadAll({ silent: true });
    } catch (error) {
      setMenuMessage(error instanceof Error ? error.message : "Impossible de mettre a jour ce role.");
    } finally {
      setMemberActionUserId(null);
    }
  };

  const removeMember = async (memberId: string, memberName: string) => {
    const confirmed = window.confirm(`Retirer ${memberName} du board ?`);
    if (!confirmed) {
      return;
    }

    setMemberActionUserId(memberId);
    setMenuMessage(null);
    try {
      await apiClient.delete(`/boards/${boardId}/members/${memberId}`);
      setMenuMessage("Membre retire du board.");
      await reloadAll({ silent: true });
    } catch (error) {
      setMenuMessage(error instanceof Error ? error.message : "Impossible de retirer ce membre.");
    } finally {
      setMemberActionUserId(null);
    }
  };

  const toggleCustomPermission = (key: keyof BoardPermissionSet) => {
    setCustomRolePermissions((previous) => ({
      ...previous,
      [key]: !previous[key]
    }));
  };

  const createCustomRole = async () => {
    if (!hasPremiumRolesAccess) {
      setMenuMessage("Un abonnement Pro ou Team actif est requis pour creer des roles personnalises.");
      return;
    }

    if (!customRoleName.trim()) {
      return;
    }

    setCreatingCustomRole(true);
    setMenuMessage(null);
    try {
      await apiClient.post(`/boards/${boardId}/roles`, {
        name: customRoleName.trim(),
        baseRole: customRoleBaseRole,
        permissions: customRolePermissions
      });
      setCustomRoleName("");
      setCustomRoleBaseRole("MEMBER");
      setCustomRolePermissions({ ...emptyPermissionDraft });
      setMenuMessage("Role personnalise cree.");
      await reloadAll({ silent: true });
    } catch (error) {
      setMenuMessage(error instanceof Error ? error.message : "Impossible de creer ce role.");
    } finally {
      setCreatingCustomRole(false);
    }
  };

  const deleteCustomRole = async (roleId: string, roleName: string) => {
    const confirmed = window.confirm(`Supprimer le role "${roleName}" ?`);
    if (!confirmed) {
      return;
    }

    setDeletingRoleId(roleId);
    setMenuMessage(null);
    try {
      const response = await apiClient.delete<{
        success: boolean;
        reassignedMembers: number;
      }>(`/boards/${boardId}/roles/${roleId}`);
      setMenuMessage(`Role supprime. ${response.reassignedMembers} membre(s) reassignes.`);
      await reloadAll({ silent: true });
    } catch (error) {
      setMenuMessage(error instanceof Error ? error.message : "Impossible de supprimer ce role.");
    } finally {
      setDeletingRoleId(null);
    }
  };

  const resetFilters = () => {
    setMemberFilter("");
    setLabelFilter("");
    setQuery("");
  };

  const syncGithub = async () => {
    if (!canManageGithub) {
      setMenuMessage("Tu n'as pas la permission de synchroniser GitHub sur ce board.");
      return;
    }

    if (!hasGithubAccess) {
      setMenuMessage("Abonnement Pro ou Team actif requis pour synchroniser avec GitHub.");
      return;
    }

    setSyncingGithub(true);
    setMenuMessage(null);
    try {
      await apiClient.post<{
        success: boolean;
        syncedGithubMembers: number;
        syncedGithubIssues: number;
        syncedGithubComments: number;
      }>(`/boards/${boardId}/github/sync`);
      await reloadAll({ silent: true });
    } catch (error) {
      setMenuMessage(error instanceof Error ? error.message : "Echec de la synchronisation GitHub.");
    } finally {
      setSyncingGithub(false);
    }
  };

  const updateBoardCover = async (input: { presetId?: string | null; imageUrl?: string | null }) => {
    if (!canManageBoardSettings) {
      setMenuMessage("Tu n'as pas la permission de modifier le fond de ce board.");
      return;
    }

    const nextImageUrl = input.imageUrl?.trim() ?? "";
    setUpdatingBoardAppearance(true);
    setMenuMessage(null);
    try {
      await apiClient.patch(`/boards/${boardId}`, {
        cover: {
          presetId: input.presetId ?? null,
          imageUrl: nextImageUrl || null
        }
      });
      setCoverImageUrlDraft(nextImageUrl);
      await reloadAll({ silent: true });
      setMenuMessage("Fond du board mis a jour.");
    } catch (error) {
      setMenuMessage(error instanceof Error ? error.message : "Impossible de mettre a jour le fond.");
    } finally {
      setUpdatingBoardAppearance(false);
    }
  };

  if (loadingInitial && !board) {
    return (
      <ProtectedView>
        <main className="grid min-h-screen place-items-center p-6">
          <div className="surface-panel rounded-xl px-4 py-2 text-sm text-slate-700">Chargement du board...</div>
        </main>
      </ProtectedView>
    );
  }

  if (!board) {
    return (
      <ProtectedView>
        <main className="grid min-h-screen place-items-center p-6">
          <div className="surface-panel rounded-xl px-4 py-2 text-sm text-slate-700">
            Impossible de charger ce board.
          </div>
        </main>
      </ProtectedView>
    );
  }

  return (
    <ProtectedView>
      <CloudShell
        onSearchChange={setQuery}
        searchPlaceholder="Rechercher une carte, un membre ou un label"
        searchValue={query}
        sidebarContent={sidebarContent}
        subtitle="Suivi des cartes, des membres et des integrations"
        title={board.title}
        userName={user?.name}
      >
        <div className="w-full space-y-5 px-1 pb-3">
          <header
            className="management-hero relative overflow-hidden p-4 text-slate-900 md:p-6"
            style={getBoardCoverStyle({
              coverId: board.coverId,
              coverImageUrl: board.coverImageUrl,
              seed: board.title + board.id,
              variant: "hero"
            })}
          >
            <div className="pointer-events-none absolute -left-10 top-0 h-44 w-44 rounded-full bg-white/50 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-14 right-0 h-56 w-56 rounded-full bg-sky-300/35 blur-3xl" />
            <div className="relative z-20 space-y-5">
              <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                <div className="min-w-0">
                  <Link
                    className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.2em] text-slate-600 transition hover:text-slate-900"
                    href={`/boards?workspaceId=${board.workspaceId}`}
                  >
                    <ArrowLeft size={14} /> Retour a l&apos;espace de travail
                  </Link>
                  <p className="section-caption mt-3">Tableau</p>
                  <h1 className="mt-2 truncate text-3xl font-bold md:text-4xl">{board.title}</h1>
                  <p className="mt-1 text-sm muted-copy">{board.description ?? "Aucune description"}</p>
                  <p className="mt-2 text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
                    Espace de travail: {board.workspace.name}
                  </p>
                  {hasGithubAccess ? (
                    <p className="mt-2 inline-flex items-center gap-2 text-xs font-semibold text-slate-600">
                      {board.githubEnabled ? <Github size={13} /> : null}
                      GitHub: {board.githubEnabled ? board.githubRepository ?? "configure" : "desactive"}
                    </p>
                  ) : (
                    <p className="mt-2 inline-flex items-center gap-2 text-xs font-semibold text-slate-600">
                      <LockKeyhole size={13} />
                      GitHub reserve aux plans Pro et Team
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 self-start">
                  {hasGithubAccess && canManageGithub && board.githubEnabled ? (
                    <button
                      className="primary-btn inline-flex items-center gap-1 px-3 py-2 text-sm"
                      disabled={syncingGithub}
                      onClick={() => void syncGithub()}
                      type="button"
                    >
                      {syncingGithub ? "Sync..." : "Sync GitHub"}
                    </button>
                  ) : null}
                  <Link className="secondary-btn inline-flex items-center gap-1 px-3 py-2 text-sm" href="/pricing">
                    Abonnements
                  </Link>
                  <NotificationsPopover />
                  <button
                    className="secondary-btn inline-flex items-center gap-2 px-3 py-2 text-sm xl:hidden"
                    onClick={() => setMenuOpen((open) => !open)}
                    type="button"
                  >
                    {menuOpen ? <X size={15} /> : <SlidersHorizontal size={15} />}
                    Menu
                  </button>
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <article className="rounded-[1rem] border border-white/80 bg-white/80 px-3.5 py-3 backdrop-blur">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                    Cartes visibles
                  </p>
                  <p className="mt-1 text-xl font-bold text-slate-900">
                    {visibleCardsCount}/{totalCardsCount}
                  </p>
                </article>
                <article className="rounded-[1rem] border border-white/80 bg-white/80 px-3.5 py-3 backdrop-blur">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                    Listes
                  </p>
                  <p className="mt-1 text-xl font-bold text-slate-900">{board.lists.length}</p>
                </article>
                <article className="rounded-[1rem] border border-white/80 bg-white/80 px-3.5 py-3 backdrop-blur">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                    Membres
                  </p>
                  <p className="mt-1 text-xl font-bold text-slate-900">{board.members.length}</p>
                </article>
                <article className="rounded-[1rem] border border-white/80 bg-white/80 px-3.5 py-3 backdrop-blur">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                    GitHub
                  </p>
                  <p className="mt-1 text-xl font-bold text-slate-900">
                    {board.githubEnabled ? "Actif" : "Inactif"}
                  </p>
                  <p className="truncate text-xs font-medium text-slate-500">
                    {board.githubEnabled ? board.githubRepository ?? "Depot configure" : "Synchronisation coupee"}
                  </p>
                </article>
              </div>
            </div>
          </header>

          {menuOpen ? (
            <>
              <button
                aria-label="Fermer le menu board"
                className="fixed inset-0 z-40 bg-slate-950/16 xl:hidden"
                onClick={() => setMenuOpen(false)}
                type="button"
              />
              <BoardQuickMenu
                className="fixed inset-y-3 right-3 z-50 w-[min(92vw,27rem)] xl:hidden"
                onClose={() => setMenuOpen(false)}
              />
            </>
          ) : null}

          <div className="mt-4 flex flex-col gap-4 xl:flex-row xl:items-start">
            <div className="min-w-0 flex-1 space-y-4">
              <div className="relative grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
                <section className="surface-muted rounded-2xl border border-white/70 bg-white/82 p-4 backdrop-blur">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.13em] text-slate-500">Filtres</p>
                    <button
                      className="secondary-btn px-2.5 py-1 text-[11px] uppercase tracking-[0.08em]"
                      disabled={!hasActiveFilters}
                      onClick={resetFilters}
                      type="button"
                    >
                      Reinitialiser
                    </button>
                  </div>

                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <select className="soft-input" onChange={(event) => setMemberFilter(event.target.value)} value={memberFilter}>
                      <option value="">Tous les membres</option>
                      {board.members.map((member) => (
                        <option key={member.userId} value={member.userId}>
                          {member.user.name}
                        </option>
                      ))}
                    </select>

                    <select className="soft-input" onChange={(event) => setLabelFilter(event.target.value)} value={labelFilter}>
                      <option value="">Tous les labels</option>
                      {board.labels.map((label) => (
                        <option key={label.id} value={label.id}>
                          {label.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {refreshing ? <span className="badge-pill">Mise a jour...</span> : null}
                    <span className="badge-pill">
                      {visibleCardsCount}/{totalCardsCount} visibles
                    </span>
                    <span className="badge-pill">{myAssignedCardsCount} mes cartes</span>
                    <span className="badge-pill">{board.members.length} membres</span>
                    <span className="badge-pill">{board.labels.length} labels</span>
                    {hasActiveFilters ? <span className="badge-pill">Filtres actifs</span> : null}
                  </div>
                </section>

                <article className="surface-muted rounded-2xl border border-white/70 bg-white/82 px-4 py-4 backdrop-blur">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.13em] text-slate-500">Activite 24h</p>
                  <p className="mt-1 text-2xl font-bold text-slate-900">{recentActivityCount}</p>
                  <p className="text-xs text-slate-500">Evenements recents</p>
                </article>

                <article className="surface-muted rounded-2xl border border-white/70 bg-white/82 px-4 py-4 backdrop-blur">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.13em] text-slate-500">
                    Cadence equipe
                  </p>
                  <p className="mt-1 text-2xl font-bold text-slate-900">{myAssignedCardsCount}</p>
                  <p className="text-xs text-slate-500">cartes qui te sont assignees</p>
                  <p className="mt-3 text-[11px] font-medium uppercase tracking-[0.12em] text-slate-500">
                    Workspace
                  </p>
                  <p className="mt-1 truncate text-sm font-semibold text-slate-800">{board.workspace.name}</p>
                </article>
              </div>

              <div className="min-w-0">
                <KanbanBoard board={board} filteredCardIds={matchingCardIds} onBoardUpdate={setBoard} onCardClick={setSelectedCardId} />
              </div>

              <div className="xl:hidden">
                <ActivityFeed activities={activities} />
              </div>
            </div>

            <div className="hidden w-[23rem] shrink-0 xl:block">
              <div className="sticky top-[5rem] space-y-4">
                <BoardQuickMenu />
                <ActivityFeed activities={activities} />
              </div>
            </div>
          </div>
        </div>

        {selectedCard ? <CardModal board={board} card={selectedCard} onBoardRefresh={reloadAll} onClose={() => setSelectedCardId(null)} /> : null}
      </CloudShell>
    </ProtectedView>
  );
}
