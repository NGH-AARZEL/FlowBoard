import type { BoardRole, Prisma } from "@prisma/client";
import { prisma } from "../prisma.js";
import { ApiError } from "../lib/api-error.js";
import {
  hasAtLeastRole,
  resolveBoardPermissions,
  type BoardPermission,
  type BoardPermissionSet
} from "../lib/permissions.js";

const membershipWithRoleSelect = {
  role: true,
  customRole: {
    select: {
      baseRole: true,
      canManageBoardSettings: true,
      canManageMembers: true,
      canManageRoles: true,
      canManageLists: true,
      canManageCards: true,
      canManageLabels: true,
      canManageGithub: true,
      canDeleteBoard: true
    }
  }
} satisfies Prisma.BoardMemberSelect;

export type BoardMembershipWithCustomRole = Prisma.BoardMemberGetPayload<{
  select: typeof membershipWithRoleSelect;
}>;

export const requireBoardMembership = async (boardId: string, userId: string) => {
  const membership = await prisma.boardMember.findUnique({
    where: {
      boardId_userId: {
        boardId,
        userId
      }
    },
    select: membershipWithRoleSelect
  });

  if (!membership) {
    throw new ApiError(403, "Board access denied.");
  }

  return membership;
};

export const requireBoardRole = async (
  boardId: string,
  userId: string,
  minimumRole: BoardRole
) => {
  const membership = await requireBoardMembership(boardId, userId);
  const effectiveRole = membership.customRole?.baseRole ?? membership.role;

  if (!hasAtLeastRole(effectiveRole, minimumRole)) {
    throw new ApiError(403, `Role ${minimumRole} is required.`);
  }

  return membership;
};

export const getBoardPermissions = (
  membership: Pick<BoardMembershipWithCustomRole, "role" | "customRole">
): BoardPermissionSet => {
  return resolveBoardPermissions(membership.role, membership.customRole);
};

export const requireBoardPermission = async (
  boardId: string,
  userId: string,
  permission: BoardPermission
) => {
  const membership = await requireBoardMembership(boardId, userId);
  const permissions = getBoardPermissions(membership);

  if (!permissions[permission]) {
    throw new ApiError(403, `Permission ${permission} is required.`);
  }

  return { membership, permissions };
};
