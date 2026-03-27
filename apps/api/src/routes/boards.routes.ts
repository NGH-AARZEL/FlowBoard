import { ActivityType, BoardRole } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../lib/async-handler.js";
import { ApiError } from "../lib/api-error.js";
import { requireAuth } from "../middleware/auth.js";
import { prisma } from "../prisma.js";
import { env } from "../config/env.js";
import {
  getBoardPermissions,
  requireBoardMembership,
  requireBoardPermission
} from "../services/board-access.service.js";
import { createActivity, getBoardMemberIds } from "../services/activity.service.js";
import { sendBoardInviteMail } from "../services/mail.service.js";
import {
  getUserSubscriptionSnapshot,
  requireGithubSubscription
} from "../services/subscription.service.js";
import {
  deleteStoredAttachmentFile,
  getBoardAttachmentQuota,
  serializeBoardWithAttachments
} from "../services/card-attachments.service.js";
import { requireOwnedWorkspace } from "../services/workspace.service.js";
import {
  resolveGithubSyncActorForBoard,
  syncRepositoryCollaboratorsToBoard,
  syncIssueCommentsToBoard,
  syncRepositoryIssuesToBoard
} from "../services/github.service.js";

const boardRouter = Router();

const githubConfigSchema = z
  .object({
    enabled: z.boolean().default(false),
    repository: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, "Repository must match owner/repo.")
      .optional()
      .or(z.literal(""))
  })
  .refine((value) => !value.enabled || Boolean(value.repository), {
    message: "Repository is required when GitHub is enabled.",
    path: ["repository"]
  });

const boardCoverSchema = z.object({
  presetId: z.string().trim().min(1).max(40).optional().nullable(),
  imageUrl: z.union([z.string().trim().url(), z.literal(""), z.null()]).optional()
});

const createBoardSchema = z.object({
  workspaceId: z.string().min(1),
  title: z.string().min(2).max(120),
  description: z.string().max(500).optional().or(z.literal("")),
  github: githubConfigSchema.optional(),
  cover: boardCoverSchema.optional()
});

const updateBoardSchema = z.object({
  title: z.string().min(2).max(120).optional(),
  description: z.string().max(500).optional().nullable(),
  github: githubConfigSchema.optional(),
  cover: boardCoverSchema.optional()
});

const memberRoleAssignmentSchemaObject = z.object({
  role: z.nativeEnum(BoardRole).optional(),
  customRoleId: z.string().min(1).optional()
});

const memberRoleAssignmentSchema = memberRoleAssignmentSchemaObject
  .refine((value) => !(value.role && value.customRoleId), {
    message: "Provide either role or customRoleId, not both."
  });

const inviteMemberSchema = memberRoleAssignmentSchemaObject
  .extend({
    email: z.string().email()
  })
  .refine((value) => !(value.role && value.customRoleId), {
    message: "Provide either role or customRoleId, not both."
  });

const updateMemberRoleSchema = memberRoleAssignmentSchema.refine(
  (value) => Boolean(value.role || value.customRoleId),
  {
    message: "A role update requires role or customRoleId."
  }
);

const createListSchema = z.object({
  title: z.string().min(1).max(120)
});

const reorderListsSchema = z.object({
  orderedListIds: z.array(z.string().min(1)).min(1)
});

const createLabelSchema = z.object({
  name: z.string().min(1).max(30),
  color: z
    .string()
    .regex(/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/, "Color must be a HEX value.")
    .default("#2563eb")
});

const customRolePermissionsSchema = z.object({
  canManageBoardSettings: z.boolean().default(false),
  canManageMembers: z.boolean().default(false),
  canManageRoles: z.boolean().default(false),
  canManageLists: z.boolean().default(false),
  canManageCards: z.boolean().default(false),
  canManageLabels: z.boolean().default(false),
  canManageGithub: z.boolean().default(false),
  canDeleteBoard: z.boolean().default(false)
});

const createCustomRoleSchema = z.object({
  name: z.string().trim().min(2).max(40),
  baseRole: z.nativeEnum(BoardRole).default(BoardRole.MEMBER),
  permissions: customRolePermissionsSchema
});

const updateCustomRoleSchema = z
  .object({
    name: z.string().trim().min(2).max(40).optional(),
    baseRole: z.nativeEnum(BoardRole).optional(),
    permissions: customRolePermissionsSchema.partial().optional()
  })
  .refine(
    (value) =>
      value.name !== undefined || value.baseRole !== undefined || value.permissions !== undefined,
    {
      message: "Nothing to update."
    }
  );

const boardAutoSyncThrottleMs = 60 * 1000;
const boardAutoSyncTracker = new Map<string, number>();

const normalizeBoardCover = (cover?: {
  presetId?: string | null;
  imageUrl?: string | null;
}) => {
  const imageUrl = cover?.imageUrl?.trim();
  const presetId = cover?.presetId?.trim();

  if (imageUrl) {
    return {
      coverId: null,
      coverImageUrl: imageUrl
    };
  }

  if (presetId) {
    return {
      coverId: presetId,
      coverImageUrl: null
    };
  }

  return {
    coverId: null,
    coverImageUrl: null
  };
};

const getEffectiveBoardRole = (membership: {
  role: BoardRole;
  customRole?: { baseRole: BoardRole } | null;
}): BoardRole => {
  return membership.customRole?.baseRole ?? membership.role;
};

const isSensitivePermissionSet = (permissions: {
  canManageBoardSettings: boolean;
  canManageMembers: boolean;
  canManageRoles: boolean;
  canManageGithub: boolean;
  canDeleteBoard: boolean;
}) => {
  return (
    permissions.canManageBoardSettings ||
    permissions.canManageMembers ||
    permissions.canManageRoles ||
    permissions.canManageGithub ||
    permissions.canDeleteBoard
  );
};

const resolveRoleAssignment = async (
  boardId: string,
  payload: { role?: BoardRole; customRoleId?: string },
  fallbackRole: BoardRole = BoardRole.MEMBER
) => {
  if (payload.customRoleId) {
    const customRole = await prisma.boardCustomRole.findFirst({
      where: {
        id: payload.customRoleId,
        boardId
      }
    });

    if (!customRole) {
      throw new ApiError(404, "Custom role not found.");
    }

    if (customRole.baseRole === BoardRole.OWNER) {
      throw new ApiError(400, "Custom roles cannot use OWNER as base role.");
    }

    return {
      role: customRole.baseRole,
      customRoleId: customRole.id,
      customRoleName: customRole.name,
      customPermissions: {
        canManageBoardSettings: customRole.canManageBoardSettings,
        canManageMembers: customRole.canManageMembers,
        canManageRoles: customRole.canManageRoles,
        canManageLists: customRole.canManageLists,
        canManageCards: customRole.canManageCards,
        canManageLabels: customRole.canManageLabels,
        canManageGithub: customRole.canManageGithub,
        canDeleteBoard: customRole.canDeleteBoard
      }
    };
  }

  return {
    role: payload.role ?? fallbackRole,
    customRoleId: null,
    customRoleName: null,
    customPermissions: null
  };
};

const isPrivilegedAssignment = (assignment: {
  role: BoardRole;
  customPermissions: {
    canManageBoardSettings: boolean;
    canManageMembers: boolean;
    canManageRoles: boolean;
    canManageGithub: boolean;
    canDeleteBoard: boolean;
  } | null;
}): boolean => {
  if (assignment.role === BoardRole.OWNER || assignment.role === BoardRole.ADMIN) {
    return true;
  }

  if (!assignment.customPermissions) {
    return false;
  }

  return isSensitivePermissionSet(assignment.customPermissions);
};

boardRouter.use(requireAuth);

boardRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const boards = await prisma.board.findMany({
      where: {
        members: {
          some: {
            userId: req.user!.id
          }
        }
      },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        title: true,
        description: true,
        coverId: true,
        coverImageUrl: true,
        githubEnabled: true,
        githubRepository: true,
        workspaceId: true,
        updatedAt: true,
        workspace: {
          select: {
            id: true,
            name: true,
            description: true,
            ownerId: true
          }
        },
        members: {
          where: { userId: req.user!.id },
          select: {
            role: true,
            customRoleId: true,
            customRole: {
              select: {
                id: true,
                name: true,
                baseRole: true
              }
            }
          }
        },
        _count: {
          select: {
            lists: true,
            members: true
          }
        }
      }
    });

    res.status(200).json({ boards });
  })
);

boardRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const payload = createBoardSchema.parse(req.body);
    const github = payload.github ?? { enabled: false };
    const cover = normalizeBoardCover(payload.cover);
    const workspace = await requireOwnedWorkspace(payload.workspaceId, req.user!.id);

    if (github.enabled) {
      await requireGithubSubscription(req.user!.id);
    }

    const board = await prisma.board.create({
      data: {
        title: payload.title,
        description: payload.description || null,
        coverId: cover.coverId,
        coverImageUrl: cover.coverImageUrl,
        githubEnabled: github.enabled,
        githubRepository: github.enabled ? github.repository ?? null : null,
        githubOpenListId: null,
        githubClosedListId: null,
        workspaceId: workspace.id,
        ownerId: req.user!.id,
        members: {
          create: {
            userId: req.user!.id,
            role: BoardRole.OWNER
          }
        }
      }
    });

    let syncedGithubMembers = 0;
    let syncedGithubIssues = 0;
    let syncedGithubComments = 0;
    let githubSyncWarning: string | null = null;
    if (github.enabled && github.repository) {
      const syncActorId = await resolveGithubSyncActorForBoard(board.id, req.user!.id);
      try {
        if (!syncActorId) {
          githubSyncWarning = "Board cree, mais aucun membre avec un compte GitHub connecte pour la synchronisation.";
        } else {
          syncedGithubMembers = await syncRepositoryCollaboratorsToBoard(
            board.id,
            github.repository,
            syncActorId
          );
          syncedGithubIssues = await syncRepositoryIssuesToBoard(
            board.id,
            github.repository,
            syncActorId
          );
          syncedGithubComments = await syncIssueCommentsToBoard(
            board.id,
            github.repository,
            syncActorId
          );
        }
      } catch (error) {
        githubSyncWarning = error instanceof Error ? error.message : "GitHub sync failed.";
      }
    }

    await createActivity({
      boardId: board.id,
      actorId: req.user!.id,
      type: ActivityType.BOARD_CREATED,
      message: `${req.user!.name} created board ${board.title} in workspace ${workspace.name}.`
    });

    res.status(201).json({
      board,
      syncedGithubMembers,
      syncedGithubIssues,
      syncedGithubComments,
      githubSyncWarning
    });
  })
);

boardRouter.get(
  "/:boardId",
  asyncHandler(async (req, res) => {
    const membership = await requireBoardMembership(req.params.boardId, req.user!.id);
    const myPermissions = getBoardPermissions(membership);

    const boardConfig = await prisma.board.findUnique({
      where: { id: req.params.boardId },
      select: {
        id: true,
        githubEnabled: true,
        githubRepository: true
      }
    });

    if (!boardConfig) {
      throw new ApiError(404, "Board not found.");
    }

    const now = Date.now();
    const lastSyncedAt = boardAutoSyncTracker.get(boardConfig.id) ?? 0;
    const canAutoSync = now - lastSyncedAt >= boardAutoSyncThrottleMs;

    if (
      myPermissions.canManageGithub &&
      canAutoSync &&
      boardConfig.githubEnabled &&
      boardConfig.githubRepository
    ) {
      const subscription = await getUserSubscriptionSnapshot(req.user!.id);
      const syncActorId = subscription.hasGithubAccess
        ? await resolveGithubSyncActorForBoard(boardConfig.id, req.user!.id)
        : null;

      if (syncActorId) {
        try {
          await Promise.all([
            syncRepositoryCollaboratorsToBoard(boardConfig.id, boardConfig.githubRepository, syncActorId),
            syncRepositoryIssuesToBoard(boardConfig.id, boardConfig.githubRepository, syncActorId),
            syncIssueCommentsToBoard(boardConfig.id, boardConfig.githubRepository, syncActorId)
          ]);
          boardAutoSyncTracker.set(boardConfig.id, now);
        } catch {
          // Non blocking: board must still load even if GitHub sync fails.
        }
      }
    }

    const board = await prisma.board.findUnique({
      where: { id: req.params.boardId },
      select: {
        id: true,
        title: true,
        description: true,
        coverId: true,
        coverImageUrl: true,
        githubEnabled: true,
        githubRepository: true,
        workspaceId: true,
        ownerId: true,
        workspace: {
          select: {
            id: true,
            name: true,
            description: true,
            ownerId: true
          }
        },
        members: {
          select: {
            userId: true,
            role: true,
            customRoleId: true,
            customRole: {
              select: {
                id: true,
                name: true,
                baseRole: true
              }
            },
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                githubUsername: true,
                avatarUrl: true
              }
            }
          },
          orderBy: { createdAt: "asc" }
        },
        customRoles: {
          orderBy: [{ baseRole: "desc" }, { name: "asc" }],
          select: {
            id: true,
            name: true,
            baseRole: true,
            canManageBoardSettings: true,
            canManageMembers: true,
            canManageRoles: true,
            canManageLists: true,
            canManageCards: true,
            canManageLabels: true,
            canManageGithub: true,
            canDeleteBoard: true,
            _count: {
              select: {
                members: true
              }
            }
          }
        },
        labels: {
          orderBy: { name: "asc" },
          select: {
            id: true,
            name: true,
            color: true
          }
        },
        lists: {
          orderBy: { position: "asc" },
          select: {
            id: true,
            boardId: true,
            title: true,
            position: true,
            cards: {
              orderBy: { position: "asc" },
              select: {
                id: true,
                listId: true,
                title: true,
                description: true,
                githubIssueId: true,
                githubIssueNumber: true,
                githubIssueUrl: true,
                dueDate: true,
                position: true,
                assignees: {
                  select: {
                    userId: true,
                    user: {
                      select: {
                        id: true,
                        name: true,
                        email: true,
                        githubUsername: true,
                        avatarUrl: true
                      }
                    }
                  }
                },
                labels: {
                  select: {
                    labelId: true,
                    label: true
                  }
                },
                checklists: {
                  orderBy: { position: "asc" },
                  select: {
                    id: true,
                    cardId: true,
                    title: true,
                    position: true,
                    items: {
                      orderBy: { position: "asc" },
                      select: {
                        id: true,
                        checklistId: true,
                        title: true,
                        completed: true,
                        position: true
                      }
                    }
                  }
                },
                notes: {
                  orderBy: { createdAt: "desc" },
                  select: {
                    id: true,
                    cardId: true,
                    authorId: true,
                    content: true,
                    source: true,
                    githubCommentId: true,
                    githubCommentUrl: true,
                    createdAt: true,
                    updatedAt: true,
                    author: {
                      select: {
                        id: true,
                        name: true,
                        email: true,
                        githubUsername: true,
                        avatarUrl: true
                      }
                    }
                  }
                },
                attachments: {
                  orderBy: { createdAt: "desc" },
                  select: {
                    id: true,
                    cardId: true,
                    boardId: true,
                    createdById: true,
                    fileName: true,
                    mimeType: true,
                    sizeBytes: true,
                    createdAt: true
                  }
                }
              }
            }
          }
        }
      }
    });

    if (!board) {
      throw new ApiError(404, "Board not found.");
    }

    const attachmentQuota = await getBoardAttachmentQuota(board.id);

    res.status(200).json({
      board: {
        ...serializeBoardWithAttachments(board),
        myPermissions,
        attachmentQuota
      }
    });
  })
);

boardRouter.patch(
  "/:boardId",
  asyncHandler(async (req, res) => {
    const payload = updateBoardSchema.parse(req.body);
    const { permissions } = await requireBoardPermission(
      req.params.boardId,
      req.user!.id,
      "canManageBoardSettings"
    );
    const github = payload.github;
    const cover = payload.cover ? normalizeBoardCover(payload.cover) : null;

    if (github !== undefined && !permissions.canManageGithub) {
      throw new ApiError(403, "Permission canManageGithub is required.");
    }

    if (github?.enabled) {
      await requireGithubSubscription(req.user!.id);
    }

    const board = await prisma.board.update({
      where: { id: req.params.boardId },
      data: {
        ...(payload.title !== undefined ? { title: payload.title } : {}),
        ...(payload.description !== undefined ? { description: payload.description } : {}),
        ...(cover !== null
          ? {
              coverId: cover.coverId,
              coverImageUrl: cover.coverImageUrl
            }
          : {}),
        ...(github !== undefined
          ? {
              githubEnabled: github.enabled,
              githubRepository: github.enabled ? github.repository ?? null : null,
              ...(github.enabled
                ? {}
                : {
                    githubOpenListId: null,
                    githubClosedListId: null
                  })
            }
          : {})
      }
    });

    let syncedGithubMembers = 0;
    let syncedGithubIssues = 0;
    let syncedGithubComments = 0;
    let githubSyncWarning: string | null = null;
    if (github?.enabled && github.repository) {
      const syncActorId = await resolveGithubSyncActorForBoard(board.id, req.user!.id);
      try {
        if (!syncActorId) {
          githubSyncWarning = "Aucun membre avec un compte GitHub connecte pour la synchronisation.";
        } else {
          syncedGithubMembers = await syncRepositoryCollaboratorsToBoard(
            board.id,
            github.repository,
            syncActorId
          );
          syncedGithubIssues = await syncRepositoryIssuesToBoard(
            board.id,
            github.repository,
            syncActorId
          );
          syncedGithubComments = await syncIssueCommentsToBoard(
            board.id,
            github.repository,
            syncActorId
          );
        }
      } catch (error) {
        githubSyncWarning = error instanceof Error ? error.message : "GitHub sync failed.";
      }
    }

    const memberIds = await getBoardMemberIds(board.id);
    await createActivity({
      boardId: board.id,
      actorId: req.user!.id,
      type: ActivityType.BOARD_UPDATED,
      message: `${req.user!.name} updated board settings.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(200).json({
      board,
      syncedGithubMembers,
      syncedGithubIssues,
      syncedGithubComments,
      githubSyncWarning
    });
  })
);

boardRouter.post(
  "/:boardId/github/sync",
  asyncHandler(async (req, res) => {
    await requireBoardPermission(req.params.boardId, req.user!.id, "canManageGithub");
    await requireGithubSubscription(req.user!.id);

    const board = await prisma.board.findUnique({
      where: { id: req.params.boardId },
      select: {
        id: true,
        githubEnabled: true,
        githubRepository: true
      }
    });

    if (!board) {
      throw new ApiError(404, "Board not found.");
    }

    if (!board.githubEnabled || !board.githubRepository) {
      throw new ApiError(400, "GitHub is not enabled for this board.");
    }

    const syncActorId = await resolveGithubSyncActorForBoard(board.id, req.user!.id);
    if (!syncActorId) {
      throw new ApiError(400, "No board member is connected to GitHub for synchronization.");
    }

    const [syncedGithubMembers, syncedGithubIssues] = await Promise.all([
      syncRepositoryCollaboratorsToBoard(board.id, board.githubRepository, syncActorId),
      syncRepositoryIssuesToBoard(board.id, board.githubRepository, syncActorId)
    ]);
    const syncedGithubComments = await syncIssueCommentsToBoard(
      board.id,
      board.githubRepository,
      syncActorId
    );

    res.status(200).json({
      success: true,
      syncedGithubMembers,
      syncedGithubIssues,
      syncedGithubComments
    });
  })
);

boardRouter.delete(
  "/:boardId",
  asyncHandler(async (req, res) => {
    await requireBoardPermission(req.params.boardId, req.user!.id, "canDeleteBoard");
    const attachments = await prisma.cardAttachment.findMany({
      where: { boardId: req.params.boardId },
      select: { storageKey: true }
    });

    await createActivity({
      boardId: req.params.boardId,
      actorId: req.user!.id,
      type: ActivityType.BOARD_DELETED,
      message: `${req.user!.name} deleted board.`
    });

    await prisma.board.delete({
      where: { id: req.params.boardId }
    });
    await Promise.all(attachments.map((attachment) => deleteStoredAttachmentFile(attachment.storageKey)));

    res.status(204).send();
  })
);

boardRouter.post(
  "/:boardId/invite",
  asyncHandler(async (req, res) => {
    const payload = inviteMemberSchema.parse(req.body);
    const { membership: requesterMembership } = await requireBoardPermission(
      req.params.boardId,
      req.user!.id,
      "canManageMembers"
    );
    const assignment = await resolveRoleAssignment(req.params.boardId, payload, BoardRole.MEMBER);
    const requesterIsOwner = getEffectiveBoardRole(requesterMembership) === BoardRole.OWNER;

    if (!requesterIsOwner && isPrivilegedAssignment(assignment)) {
      throw new ApiError(403, "Only board owner can invite privileged roles.");
    }

    const invitedUser = await prisma.user.findUnique({
      where: { email: payload.email.toLowerCase() }
    });

    if (!invitedUser) {
      throw new ApiError(404, "Invited user not found.");
    }

    const boardForInvite = await prisma.board.findUnique({
      where: { id: req.params.boardId },
      select: { id: true, title: true }
    });

    if (!boardForInvite) {
      throw new ApiError(404, "Board not found.");
    }

    const member = await prisma.boardMember.upsert({
      where: {
        boardId_userId: {
          boardId: req.params.boardId,
          userId: invitedUser.id
        }
      },
      create: {
        boardId: req.params.boardId,
        userId: invitedUser.id,
        invitedById: req.user!.id,
        role: assignment.role,
        customRoleId: assignment.customRoleId
      },
      update: {
        role: assignment.role,
        customRoleId: assignment.customRoleId,
        invitedById: req.user!.id
      },
      include: {
        customRole: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true
          }
        }
      }
    });

    await createActivity({
      boardId: req.params.boardId,
      actorId: req.user!.id,
      type: ActivityType.MEMBER_INVITED,
      message: `${req.user!.name} invited ${invitedUser.name} as ${assignment.customRoleName ?? assignment.role}.`,
      notifyMemberIds: [invitedUser.id],
      excludeUserIds: [req.user!.id]
    });

    let inviteMailWarning: string | null = null;
    try {
      const sent = await sendBoardInviteMail({
        email: invitedUser.email,
        invitedName: invitedUser.name,
        boardTitle: boardForInvite.title,
        inviterName: req.user!.name,
        role: assignment.customRoleName ?? assignment.role,
        boardUrl: `${env.webOrigin}/boards/${boardForInvite.id}`
      });
      if (!sent) {
        inviteMailWarning = "Member invited, but SMTP is not configured. Email was not sent.";
      }
    } catch (error) {
      inviteMailWarning =
        error instanceof Error
          ? `Member invited, but email failed: ${error.message}`
          : "Member invited, but email failed.";
    }

    res.status(200).json({ member, inviteMailWarning });
  })
);

boardRouter.patch(
  "/:boardId/members/:memberId",
  asyncHandler(async (req, res) => {
    const payload = updateMemberRoleSchema.parse(req.body);
    const { membership: requesterMembership } = await requireBoardPermission(
      req.params.boardId,
      req.user!.id,
      "canManageMembers"
    );
    const requesterIsOwner = getEffectiveBoardRole(requesterMembership) === BoardRole.OWNER;
    const assignment = await resolveRoleAssignment(req.params.boardId, payload);

    const targetMembership = await prisma.boardMember.findUnique({
      where: {
        boardId_userId: {
          boardId: req.params.boardId,
          userId: req.params.memberId
        }
      },
      include: {
        customRole: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true
          }
        }
      }
    });

    if (!targetMembership) {
      throw new ApiError(404, "Member not found.");
    }

    if (req.user!.id === targetMembership.userId) {
      throw new ApiError(400, "Cannot change your own role.");
    }

    const targetPermissions = getBoardPermissions(targetMembership);
    const targetEffectiveRole = getEffectiveBoardRole(targetMembership);
    const targetHasSensitivePermissions =
      targetEffectiveRole === BoardRole.ADMIN || isSensitivePermissionSet(targetPermissions);

    if (!requesterIsOwner && (targetEffectiveRole === BoardRole.OWNER || targetHasSensitivePermissions)) {
      throw new ApiError(403, "Only owner can modify privileged members.");
    }

    if (!requesterIsOwner && isPrivilegedAssignment(assignment)) {
      throw new ApiError(403, "Only owner can assign privileged roles.");
    }

    const member = await prisma.boardMember.update({
      where: {
        boardId_userId: {
          boardId: req.params.boardId,
          userId: req.params.memberId
        }
      },
      data: {
        role: assignment.role,
        customRoleId: assignment.customRoleId
      },
      include: {
        customRole: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true
          }
        }
      }
    });

    const memberIds = await getBoardMemberIds(req.params.boardId);
    await createActivity({
      boardId: req.params.boardId,
      actorId: req.user!.id,
      type: ActivityType.MEMBER_ROLE_CHANGED,
      message: `${req.user!.name} changed ${targetMembership.user.name}'s role to ${assignment.customRoleName ?? assignment.role}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(200).json({ member });
  })
);

boardRouter.delete(
  "/:boardId/members/:memberId",
  asyncHandler(async (req, res) => {
    const { membership: requesterMembership } = await requireBoardPermission(
      req.params.boardId,
      req.user!.id,
      "canManageMembers"
    );
    const requesterIsOwner = getEffectiveBoardRole(requesterMembership) === BoardRole.OWNER;

    const targetMembership = await prisma.boardMember.findUnique({
      where: {
        boardId_userId: {
          boardId: req.params.boardId,
          userId: req.params.memberId
        }
      },
      include: {
        customRole: true,
        user: {
          select: {
            id: true,
            name: true
          }
        }
      }
    });

    if (!targetMembership) {
      throw new ApiError(404, "Member not found.");
    }

    const targetEffectiveRole = getEffectiveBoardRole(targetMembership);
    const targetPermissions = getBoardPermissions(targetMembership);
    if (targetEffectiveRole === BoardRole.OWNER) {
      throw new ApiError(400, "Owner cannot be removed.");
    }

    if (
      !requesterIsOwner &&
      (targetEffectiveRole === BoardRole.ADMIN || isSensitivePermissionSet(targetPermissions))
    ) {
      throw new ApiError(403, "Only owner can remove privileged members.");
    }

    await prisma.boardMember.delete({
      where: {
        boardId_userId: {
          boardId: req.params.boardId,
          userId: req.params.memberId
        }
      }
    });

    const memberIds = await getBoardMemberIds(req.params.boardId);
    await createActivity({
      boardId: req.params.boardId,
      actorId: req.user!.id,
      type: ActivityType.MEMBER_REMOVED,
      message: `${req.user!.name} removed ${targetMembership.user.name} from board.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(204).send();
  })
);

boardRouter.get(
  "/:boardId/roles",
  asyncHandler(async (req, res) => {
    await requireBoardMembership(req.params.boardId, req.user!.id);

    const roles = await prisma.boardCustomRole.findMany({
      where: { boardId: req.params.boardId },
      orderBy: [{ baseRole: "desc" }, { name: "asc" }],
      include: {
        _count: {
          select: {
            members: true
          }
        }
      }
    });

    res.status(200).json({ roles });
  })
);

boardRouter.post(
  "/:boardId/roles",
  asyncHandler(async (req, res) => {
    const payload = createCustomRoleSchema.parse(req.body);
    await requireBoardPermission(req.params.boardId, req.user!.id, "canManageRoles");
    const subscription = await getUserSubscriptionSnapshot(req.user!.id);

    if (!subscription.hasGithubAccess) {
      throw new ApiError(403, "Un abonnement Pro ou Team actif est requis pour creer des roles personnalises.");
    }

    if (payload.baseRole === BoardRole.OWNER) {
      throw new ApiError(400, "OWNER cannot be used as base role for custom roles.");
    }

    const role = await prisma.boardCustomRole.create({
      data: {
        boardId: req.params.boardId,
        name: payload.name,
        baseRole: payload.baseRole,
        ...payload.permissions
      }
    });

    const memberIds = await getBoardMemberIds(req.params.boardId);
    await createActivity({
      boardId: req.params.boardId,
      actorId: req.user!.id,
      type: ActivityType.BOARD_UPDATED,
      message: `${req.user!.name} created custom role ${role.name}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(201).json({ role });
  })
);

boardRouter.patch(
  "/:boardId/roles/:roleId",
  asyncHandler(async (req, res) => {
    const payload = updateCustomRoleSchema.parse(req.body);
    await requireBoardPermission(req.params.boardId, req.user!.id, "canManageRoles");

    const role = await prisma.boardCustomRole.findFirst({
      where: {
        id: req.params.roleId,
        boardId: req.params.boardId
      }
    });

    if (!role) {
      throw new ApiError(404, "Custom role not found.");
    }

    const nextBaseRole = payload.baseRole ?? role.baseRole;
    if (nextBaseRole === BoardRole.OWNER) {
      throw new ApiError(400, "OWNER cannot be used as base role for custom roles.");
    }

    const updatedRole = await prisma.boardCustomRole.update({
      where: { id: role.id },
      data: {
        ...(payload.name !== undefined ? { name: payload.name } : {}),
        ...(payload.baseRole !== undefined ? { baseRole: payload.baseRole } : {}),
        ...(payload.permissions ?? {})
      }
    });

    await prisma.boardMember.updateMany({
      where: {
        boardId: req.params.boardId,
        customRoleId: role.id
      },
      data: {
        role: updatedRole.baseRole
      }
    });

    const memberIds = await getBoardMemberIds(req.params.boardId);
    await createActivity({
      boardId: req.params.boardId,
      actorId: req.user!.id,
      type: ActivityType.BOARD_UPDATED,
      message: `${req.user!.name} updated custom role ${updatedRole.name}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(200).json({ role: updatedRole });
  })
);

boardRouter.delete(
  "/:boardId/roles/:roleId",
  asyncHandler(async (req, res) => {
    await requireBoardPermission(req.params.boardId, req.user!.id, "canManageRoles");

    const role = await prisma.boardCustomRole.findFirst({
      where: {
        id: req.params.roleId,
        boardId: req.params.boardId
      }
    });

    if (!role) {
      throw new ApiError(404, "Custom role not found.");
    }

    const [updateResult] = await prisma.$transaction([
      prisma.boardMember.updateMany({
        where: {
          boardId: req.params.boardId,
          customRoleId: role.id
        },
        data: {
          role: role.baseRole,
          customRoleId: null
        }
      }),
      prisma.boardCustomRole.delete({
        where: { id: role.id }
      })
    ]);

    const memberIds = await getBoardMemberIds(req.params.boardId);
    await createActivity({
      boardId: req.params.boardId,
      actorId: req.user!.id,
      type: ActivityType.BOARD_UPDATED,
      message: `${req.user!.name} deleted custom role ${role.name}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(200).json({
      success: true,
      reassignedMembers: updateResult.count
    });
  })
);

boardRouter.post(
  "/:boardId/lists",
  asyncHandler(async (req, res) => {
    const payload = createListSchema.parse(req.body);
    await requireBoardPermission(req.params.boardId, req.user!.id, "canManageLists");

    const currentLastList = await prisma.boardList.findFirst({
      where: { boardId: req.params.boardId },
      orderBy: { position: "desc" },
      select: { position: true }
    });

    const list = await prisma.boardList.create({
      data: {
        boardId: req.params.boardId,
        title: payload.title,
        position: (currentLastList?.position ?? 0) + 1024
      }
    });

    const memberIds = await getBoardMemberIds(req.params.boardId);
    await createActivity({
      boardId: req.params.boardId,
      actorId: req.user!.id,
      listId: list.id,
      type: ActivityType.LIST_CREATED,
      message: `${req.user!.name} created list ${list.title}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(201).json({ list });
  })
);

boardRouter.post(
  "/:boardId/lists/reorder",
  asyncHandler(async (req, res) => {
    const payload = reorderListsSchema.parse(req.body);
    await requireBoardPermission(req.params.boardId, req.user!.id, "canManageLists");

    const lists = await prisma.boardList.findMany({
      where: {
        boardId: req.params.boardId,
        id: { in: payload.orderedListIds }
      },
      select: { id: true }
    });

    if (lists.length !== payload.orderedListIds.length) {
      throw new ApiError(400, "All list ids must belong to the board.");
    }

    await prisma.$transaction(
      payload.orderedListIds.map((listId, index) =>
        prisma.boardList.update({
          where: { id: listId },
          data: { position: (index + 1) * 1024 }
        })
      )
    );

    const memberIds = await getBoardMemberIds(req.params.boardId);
    await createActivity({
      boardId: req.params.boardId,
      actorId: req.user!.id,
      type: ActivityType.LIST_REORDERED,
      message: `${req.user!.name} reordered board lists.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(200).json({ success: true });
  })
);

boardRouter.get(
  "/:boardId/labels",
  asyncHandler(async (req, res) => {
    await requireBoardMembership(req.params.boardId, req.user!.id);

    const labels = await prisma.label.findMany({
      where: {
        boardId: req.params.boardId
      },
      orderBy: { name: "asc" }
    });

    res.status(200).json({ labels });
  })
);

boardRouter.post(
  "/:boardId/labels",
  asyncHandler(async (req, res) => {
    const payload = createLabelSchema.parse(req.body);
    await requireBoardPermission(req.params.boardId, req.user!.id, "canManageLabels");

    const label = await prisma.label.create({
      data: {
        boardId: req.params.boardId,
        name: payload.name,
        color: payload.color
      }
    });

    const memberIds = await getBoardMemberIds(req.params.boardId);
    await createActivity({
      boardId: req.params.boardId,
      actorId: req.user!.id,
      type: ActivityType.LABEL_CREATED,
      message: `${req.user!.name} created label ${label.name}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(201).json({ label });
  })
);

export { boardRouter };
