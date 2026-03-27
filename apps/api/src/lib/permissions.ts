import type { BoardCustomRole, BoardRole } from "@prisma/client";

const roleRank: Record<BoardRole, number> = {
  OWNER: 4,
  ADMIN: 3,
  MEMBER: 2,
  VIEWER: 1
};

export const hasAtLeastRole = (current: BoardRole, minimum: BoardRole): boolean => {
  return roleRank[current] >= roleRank[minimum];
};

export interface BoardPermissionSet {
  canManageBoardSettings: boolean;
  canManageMembers: boolean;
  canManageRoles: boolean;
  canManageLists: boolean;
  canManageCards: boolean;
  canManageLabels: boolean;
  canManageGithub: boolean;
  canDeleteBoard: boolean;
}

export type BoardPermission = keyof BoardPermissionSet;

type CustomRolePermissionShape = Pick<
  BoardCustomRole,
  | "baseRole"
  | "canManageBoardSettings"
  | "canManageMembers"
  | "canManageRoles"
  | "canManageLists"
  | "canManageCards"
  | "canManageLabels"
  | "canManageGithub"
  | "canDeleteBoard"
>;

const defaultPermissionsByRole: Record<BoardRole, BoardPermissionSet> = {
  OWNER: {
    canManageBoardSettings: true,
    canManageMembers: true,
    canManageRoles: true,
    canManageLists: true,
    canManageCards: true,
    canManageLabels: true,
    canManageGithub: true,
    canDeleteBoard: true
  },
  ADMIN: {
    canManageBoardSettings: true,
    canManageMembers: true,
    canManageRoles: false,
    canManageLists: true,
    canManageCards: true,
    canManageLabels: true,
    canManageGithub: true,
    canDeleteBoard: false
  },
  MEMBER: {
    canManageBoardSettings: false,
    canManageMembers: false,
    canManageRoles: false,
    canManageLists: true,
    canManageCards: true,
    canManageLabels: true,
    canManageGithub: false,
    canDeleteBoard: false
  },
  VIEWER: {
    canManageBoardSettings: false,
    canManageMembers: false,
    canManageRoles: false,
    canManageLists: false,
    canManageCards: false,
    canManageLabels: false,
    canManageGithub: false,
    canDeleteBoard: false
  }
};

export const getDefaultBoardPermissions = (role: BoardRole): BoardPermissionSet => {
  return { ...defaultPermissionsByRole[role] };
};

export const resolveBoardPermissions = (
  membershipRole: BoardRole,
  customRole: CustomRolePermissionShape | null | undefined
): BoardPermissionSet => {
  if (!customRole) {
    return getDefaultBoardPermissions(membershipRole);
  }

  const basePermissions = getDefaultBoardPermissions(customRole.baseRole);
  return {
    ...basePermissions,
    canManageBoardSettings: customRole.canManageBoardSettings,
    canManageMembers: customRole.canManageMembers,
    canManageRoles: customRole.canManageRoles,
    canManageLists: customRole.canManageLists,
    canManageCards: customRole.canManageCards,
    canManageLabels: customRole.canManageLabels,
    canManageGithub: customRole.canManageGithub,
    canDeleteBoard: customRole.canDeleteBoard
  };
};
