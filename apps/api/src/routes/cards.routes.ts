import { ActivityType } from "@prisma/client";
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { asyncHandler } from "../lib/async-handler.js";
import { ApiError } from "../lib/api-error.js";
import type { BoardPermission } from "../lib/permissions.js";
import { requireAuth } from "../middleware/auth.js";
import { prisma } from "../prisma.js";
import { requireBoardMembership, requireBoardPermission } from "../services/board-access.service.js";
import { createActivity, getBoardMemberIds } from "../services/activity.service.js";
import {
  cardAttachmentUploadMiddleware,
  deleteStoredAttachmentFile,
  ensureBoardAttachmentCapacity,
  getBoardAttachmentQuota,
  getStoredAttachmentPath,
  serializeCardAttachment,
  serializeCardWithAttachments
} from "../services/card-attachments.service.js";
import { getUserSubscriptionSnapshot } from "../services/subscription.service.js";
import {
  deleteIssueCommentOnGithub,
  parseIssueNumberFromUrl,
  parseRepositoryFromIssueUrl,
  postIssueCommentToGithub,
  setIssueAssigneesOnGithub,
  updateIssueCommentOnGithub
} from "../services/github.service.js";

const cardRouter = Router();

const createCardSchema = z.object({
  title: z.string().min(1).max(160),
  description: z.string().max(5000).optional(),
  dueDate: z.string().datetime().optional().nullable()
});

const updateCardSchema = z.object({
  title: z.string().min(1).max(160).optional(),
  description: z.string().max(5000).optional().nullable(),
  dueDate: z.string().datetime().optional().nullable(),
  listId: z.string().optional(),
  position: z.number().optional()
});

const createAssigneeSchema = z.object({
  userId: z.string().min(1)
});

const attachLabelSchema = z
  .object({
    labelId: z.string().optional(),
    name: z.string().min(1).max(30).optional(),
    color: z
      .string()
      .regex(/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/, "Color must be a HEX value.")
      .optional()
  })
  .refine((data) => Boolean(data.labelId || data.name), "Either labelId or name is required.");

const createChecklistSchema = z.object({
  title: z.string().min(1).max(120)
});

const updateChecklistSchema = z.object({
  title: z.string().min(1).max(120),
  position: z.number().optional()
});

const createChecklistItemSchema = z.object({
  title: z.string().min(1).max(240)
});

const updateChecklistItemSchema = z.object({
  title: z.string().min(1).max(240).optional(),
  completed: z.boolean().optional(),
  position: z.number().optional()
});

const createCardNoteSchema = z.object({
  content: z.string().trim().min(1).max(4000)
});

const updateCardNoteSchema = z.object({
  content: z.string().trim().min(1).max(4000)
});

const searchSchema = z.object({
  boardId: z.string().min(1),
  query: z.string().optional(),
  memberId: z.string().optional(),
  labelId: z.string().optional(),
  limit: z.coerce.number().min(1).max(100).optional()
});

const githubSubscriptionWarningMessage =
  "Abonnement Pro ou Team actif requis pour synchroniser avec GitHub.";

const handleSingleCardAttachmentUpload: RequestHandler = (req, res, next) => {
  cardAttachmentUploadMiddleware.single("file")(req as any, res as any, (error: unknown) => {
    if (!error) {
      next();
      return;
    }

    if (
      typeof error === "object" &&
      error !== null &&
      (error as { code?: string }).code === "LIMIT_FILE_SIZE"
    ) {
      next(new ApiError(413, "Le fichier depasse la limite maximale autorisee."));
      return;
    }

    next(error as Error);
  });
};

cardRouter.use(requireAuth);

const getCardContext = async (
  cardId: string,
  userId: string,
  minimumPermission: BoardPermission = "canManageCards"
) => {
  const card = await prisma.card.findUnique({
    where: { id: cardId },
    include: {
      list: {
        select: {
          id: true,
          boardId: true,
          title: true
        }
      }
    }
  });

  if (!card) {
    throw new ApiError(404, "Card not found.");
  }

  await requireBoardPermission(card.list.boardId, userId, minimumPermission);
  return card;
};

const getNoteContext = async (
  noteId: string,
  userId: string,
  minimumPermission: BoardPermission = "canManageCards"
) => {
  const note = await prisma.cardNote.findUnique({
    where: { id: noteId },
    select: {
      id: true,
      cardId: true,
      authorId: true,
      content: true,
      githubCommentId: true,
      githubCommentUrl: true,
      source: true,
      createdAt: true,
      updatedAt: true,
      card: {
        select: {
          id: true,
          title: true,
          githubIssueUrl: true,
          githubIssueNumber: true,
          list: {
            select: {
              boardId: true
            }
          }
        }
      }
    }
  });

  if (!note) {
    throw new ApiError(404, "Note not found.");
  }

  await requireBoardPermission(note.card.list.boardId, userId, minimumPermission);
  return note;
};

const getAttachmentContext = async (
  attachmentId: string,
  userId: string,
  minimumPermission: BoardPermission | null = "canManageCards"
) => {
  const attachment = await prisma.cardAttachment.findUnique({
    where: { id: attachmentId },
    select: {
      id: true,
      cardId: true,
      boardId: true,
      createdById: true,
      fileName: true,
      mimeType: true,
      sizeBytes: true,
      storageKey: true,
      createdAt: true,
      card: {
        select: {
          id: true,
          title: true
        }
      }
    }
  });

  if (!attachment) {
    throw new ApiError(404, "Piece jointe introuvable.");
  }

  if (minimumPermission) {
    await requireBoardPermission(attachment.boardId, userId, minimumPermission);
  } else {
    await requireBoardMembership(attachment.boardId, userId);
  }

  return attachment;
};

const normalizeMentionToken = (value: string): string => {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "");
};

const extractMentionTokens = (content: string): string[] => {
  const matches = content.match(/@[A-Za-z0-9._-]+/g) ?? [];
  return [...new Set(matches.map((token) => normalizeMentionToken(token.slice(1))))].filter(Boolean);
};

const resolveMentionedMemberIds = async (boardId: string, content: string): Promise<string[]> => {
  const tokens = extractMentionTokens(content);
  if (tokens.length === 0) {
    return [];
  }

  const members = await prisma.boardMember.findMany({
    where: { boardId },
    select: {
      userId: true,
      user: {
        select: {
          name: true,
          email: true,
          githubUsername: true
        }
      }
    }
  });

  const mentionedUserIds: string[] = [];
  for (const member of members) {
    const aliases = new Set<string>([
      normalizeMentionToken(member.user.email),
      normalizeMentionToken(member.user.email.split("@")[0] ?? ""),
      normalizeMentionToken(member.user.name),
      ...member.user.name
        .split(/\s+/)
        .filter(Boolean)
        .map((part) => normalizeMentionToken(part))
    ]);

    if (member.user.githubUsername) {
      aliases.add(normalizeMentionToken(member.user.githubUsername));
    }

    if (tokens.some((token) => aliases.has(token))) {
      mentionedUserIds.push(member.userId);
    }
  }

  return [...new Set(mentionedUserIds)];
};

const syncNoteMentions = async (noteId: string, mentionedUserIds: string[]) => {
  await prisma.cardNoteMention.deleteMany({
    where: { noteId }
  });

  if (mentionedUserIds.length > 0) {
    await prisma.cardNoteMention.createMany({
      data: mentionedUserIds.map((userId) => ({
        noteId,
        userId
      })),
      skipDuplicates: true
    });
  }
};

const notifyMentionedUsers = async ({
  boardId,
  actorId,
  actorName,
  cardTitle,
  mentionedUserIds
}: {
  boardId: string;
  actorId: string;
  actorName: string;
  cardTitle: string;
  mentionedUserIds: string[];
}) => {
  const recipients = [...new Set(mentionedUserIds)].filter((userId) => userId !== actorId);
  if (recipients.length === 0) {
    return;
  }

  await prisma.notification.createMany({
    data: recipients.map((userId) => ({
      userId,
      boardId,
      message: `${actorName} t'a mentionne dans une note sur la carte ${cardTitle}.`
    }))
  });
};

const resolveGitHubLinkContext = async (
  boardId: string,
  githubIssueUrl: string | null,
  githubIssueNumber: number | null
) => {
  const board = await prisma.board.findUnique({
    where: { id: boardId },
    select: {
      githubEnabled: true,
      githubRepository: true
    }
  });

  const repositoryFromIssueUrl = githubIssueUrl ? parseRepositoryFromIssueUrl(githubIssueUrl) : null;
  const repository = board?.githubEnabled
    ? (board.githubRepository ?? repositoryFromIssueUrl)
    : repositoryFromIssueUrl;
  const issueNumber = githubIssueNumber ?? (githubIssueUrl ? parseIssueNumberFromUrl(githubIssueUrl) : null);

  return { repository, issueNumber };
};

const resolveGithubSyncActorId = async (boardId: string, preferredUserId: string): Promise<string | null> => {
  const preferred = await prisma.user.findUnique({
    where: { id: preferredUserId },
    select: { id: true, githubAccessToken: true }
  });

  if (preferred?.githubAccessToken) {
    return preferred.id;
  }

  const boardWithOwner = await prisma.board.findUnique({
    where: { id: boardId },
    select: {
      ownerId: true,
      owner: {
        select: {
          githubAccessToken: true
        }
      }
    }
  });

  if (boardWithOwner?.owner?.githubAccessToken) {
    return boardWithOwner.ownerId;
  }

  const memberWithToken = await prisma.boardMember.findFirst({
    where: {
      boardId,
      user: {
        githubAccessToken: {
          not: null
        }
      }
    },
    select: {
      userId: true
    }
  });

  return memberWithToken?.userId ?? null;
};

const syncCardAssigneesToGithubIfLinked = async ({
  cardId,
  boardId,
  githubIssueUrl,
  githubIssueNumber,
  preferredActorUserId
}: {
  cardId: string;
  boardId: string;
  githubIssueUrl: string | null;
  githubIssueNumber: number | null;
  preferredActorUserId: string;
}): Promise<{ githubSynced: boolean; githubSyncWarning: string | null }> => {
  const { repository, issueNumber } = await resolveGitHubLinkContext(boardId, githubIssueUrl, githubIssueNumber);
  if (!repository || !issueNumber) {
    return { githubSynced: false, githubSyncWarning: null };
  }

  const subscription = await getUserSubscriptionSnapshot(preferredActorUserId);
  if (!subscription.hasGithubAccess) {
    return {
      githubSynced: false,
      githubSyncWarning: githubSubscriptionWarningMessage
    };
  }

  const githubActorId = await resolveGithubSyncActorId(boardId, preferredActorUserId);
  if (!githubActorId) {
    return {
      githubSynced: false,
      githubSyncWarning: "Aucun membre du board n'a un compte GitHub connecte pour synchroniser les affectations."
    };
  }

  const assignments = await prisma.cardAssignee.findMany({
    where: { cardId },
    select: {
      user: {
        select: {
          githubUsername: true
        }
      }
    }
  });

  const usernames = [
    ...new Set(
      assignments
        .map((assignment) => assignment.user.githubUsername?.trim())
        .filter((value): value is string => Boolean(value))
    )
  ];

  try {
    await setIssueAssigneesOnGithub({
      actorUserId: githubActorId,
      repository,
      issueNumber,
      assignees: usernames
    });

    return { githubSynced: true, githubSyncWarning: null };
  } catch (error) {
    return {
      githubSynced: false,
      githubSyncWarning:
        error instanceof Error
          ? error.message
          : "Impossible de synchroniser les affectations sur GitHub."
    };
  }
};

cardRouter.get(
  "/cards/search",
  asyncHandler(async (req, res) => {
    const payload = searchSchema.parse(req.query);
    await requireBoardMembership(payload.boardId, req.user!.id);

    const cards = await prisma.card.findMany({
      where: {
        list: {
          boardId: payload.boardId
        },
        ...(payload.query
          ? {
              OR: [
                {
                  title: {
                    contains: payload.query,
                    mode: "insensitive"
                  }
                },
                {
                  description: {
                    contains: payload.query,
                    mode: "insensitive"
                  }
                }
              ]
            }
          : {}),
        ...(payload.memberId
          ? {
              assignees: {
                some: {
                  userId: payload.memberId
                }
              }
            }
          : {}),
        ...(payload.labelId
          ? {
              labels: {
                some: {
                  labelId: payload.labelId
                }
              }
            }
          : {})
      },
      take: payload.limit ?? 50,
      orderBy: {
        updatedAt: "desc"
      },
      select: {
        id: true
      }
    });

    res.status(200).json({ cards });
  })
);

cardRouter.post(
  "/lists/:listId/cards",
  asyncHandler(async (req, res) => {
    const payload = createCardSchema.parse(req.body);

    const list = await prisma.boardList.findUnique({
      where: { id: req.params.listId },
      select: {
        id: true,
        boardId: true,
        title: true
      }
    });

    if (!list) {
      throw new ApiError(404, "List not found.");
    }

    await requireBoardPermission(list.boardId, req.user!.id, "canManageCards");

    const lastCard = await prisma.card.findFirst({
      where: { listId: list.id },
      orderBy: { position: "desc" },
      select: { position: true }
    });

    const card = await prisma.card.create({
      data: {
        listId: list.id,
        title: payload.title,
        description: payload.description,
        dueDate: payload.dueDate ? new Date(payload.dueDate) : null,
        createdById: req.user!.id,
        position: (lastCard?.position ?? 0) + 1024
      },
      include: {
        assignees: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true
              }
            }
          }
        },
        labels: {
          include: {
            label: true
          }
        },
        checklists: {
          include: {
            items: true
          }
        },
        notes: {
          orderBy: { createdAt: "desc" },
          include: {
            author: {
              select: {
                id: true,
                name: true,
                email: true
              }
            }
          }
        },
        attachments: {
          orderBy: { createdAt: "desc" }
        }
      }
    });

    const memberIds = await getBoardMemberIds(list.boardId);
    await createActivity({
      boardId: list.boardId,
      actorId: req.user!.id,
      listId: list.id,
      cardId: card.id,
      type: ActivityType.CARD_CREATED,
      message: `${req.user!.name} created card ${card.title}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(201).json({ card: serializeCardWithAttachments(card) });
  })
);

cardRouter.patch(
  "/cards/:cardId",
  asyncHandler(async (req, res) => {
    const payload = updateCardSchema.parse(req.body);
    const card = await getCardContext(req.params.cardId, req.user!.id);

    let targetListId = card.listId;
    if (payload.listId) {
      const targetList = await prisma.boardList.findUnique({
        where: { id: payload.listId },
        select: {
          id: true,
          boardId: true
        }
      });

      if (!targetList || targetList.boardId !== card.list.boardId) {
        throw new ApiError(400, "Target list must belong to the same board.");
      }

      targetListId = targetList.id;
    }

    let targetPosition = payload.position;
    if (targetPosition === undefined && payload.listId && payload.listId !== card.listId) {
      const lastCard = await prisma.card.findFirst({
        where: { listId: payload.listId },
        orderBy: { position: "desc" },
        select: { position: true }
      });
      targetPosition = (lastCard?.position ?? 0) + 1024;
    }

    const updated = await prisma.card.update({
      where: { id: card.id },
      data: {
        ...(payload.title !== undefined ? { title: payload.title } : {}),
        ...(payload.description !== undefined ? { description: payload.description } : {}),
        ...(payload.dueDate !== undefined
          ? { dueDate: payload.dueDate ? new Date(payload.dueDate) : null }
          : {}),
        ...(targetListId !== card.listId ? { listId: targetListId } : {}),
        ...(targetPosition !== undefined ? { position: targetPosition } : {})
      },
      include: {
        assignees: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true
              }
            }
          }
        },
        labels: {
          include: {
            label: true
          }
        },
        checklists: {
          orderBy: { position: "asc" },
          include: {
            items: {
              orderBy: { position: "asc" }
            }
          }
        },
        notes: {
          orderBy: { createdAt: "desc" },
          include: {
            author: {
              select: {
                id: true,
                name: true,
                email: true
              }
            }
          }
        },
        attachments: {
          orderBy: { createdAt: "desc" }
        }
      }
    });

    const dueDateChanged = payload.dueDate !== undefined;
    const moved = payload.listId !== undefined && payload.listId !== card.listId;

    const memberIds = await getBoardMemberIds(card.list.boardId);
    await createActivity({
      boardId: card.list.boardId,
      actorId: req.user!.id,
      listId: updated.listId,
      cardId: card.id,
      type: moved ? ActivityType.CARD_MOVED : dueDateChanged ? ActivityType.DUE_DATE_UPDATED : ActivityType.CARD_UPDATED,
      message: moved
        ? `${req.user!.name} moved card ${updated.title}.`
        : dueDateChanged
          ? `${req.user!.name} updated due date of card ${updated.title}.`
          : `${req.user!.name} updated card ${updated.title}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(200).json({ card: serializeCardWithAttachments(updated) });
  })
);

cardRouter.post(
  "/cards/:cardId/attachments",
  handleSingleCardAttachmentUpload,
  asyncHandler(async (req, res) => {
    const card = await getCardContext(req.params.cardId, req.user!.id);
    const uploadedFile = req.file;

    if (!uploadedFile) {
      throw new ApiError(400, "Aucun fichier recu.");
    }

    try {
      await ensureBoardAttachmentCapacity(card.list.boardId, uploadedFile.size);

      const attachment = await prisma.cardAttachment.create({
        data: {
          cardId: card.id,
          boardId: card.list.boardId,
          createdById: req.user!.id,
          fileName:
            uploadedFile.originalname.replace(/[\\/]+/g, " ").trim().slice(0, 240) ||
            uploadedFile.filename,
          mimeType: uploadedFile.mimetype || "application/octet-stream",
          sizeBytes: BigInt(uploadedFile.size),
          storageKey: uploadedFile.filename
        }
      });

      const memberIds = await getBoardMemberIds(card.list.boardId);
      await createActivity({
        boardId: card.list.boardId,
        actorId: req.user!.id,
        cardId: card.id,
        type: ActivityType.CARD_UPDATED,
        message: `${req.user!.name} added attachment ${attachment.fileName} to card ${card.title}.`,
        notifyMemberIds: memberIds,
        excludeUserIds: [req.user!.id]
      });

      const quota = await getBoardAttachmentQuota(card.list.boardId);

      res.status(201).json({
        attachment: serializeCardAttachment(attachment),
        quota
      });
    } catch (error) {
      await deleteStoredAttachmentFile(uploadedFile.filename);
      throw error;
    }
  })
);

cardRouter.get(
  "/attachments/:attachmentId/file",
  asyncHandler(async (req, res) => {
    const attachment = await getAttachmentContext(req.params.attachmentId, req.user!.id, null);
    const filePath = getStoredAttachmentPath(attachment.storageKey);
    const contentDisposition = attachment.mimeType.toLowerCase().startsWith("image/")
      ? "inline"
      : "attachment";

    res.setHeader("Content-Type", attachment.mimeType);
    res.setHeader(
      "Content-Disposition",
      `${contentDisposition}; filename*=UTF-8''${encodeURIComponent(attachment.fileName)}`
    );

    await new Promise<void>((resolve, reject) => {
      res.sendFile(filePath, (error) => {
        if (error) {
          reject(new ApiError(404, "Fichier introuvable."));
          return;
        }

        resolve();
      });
    });
  })
);

cardRouter.delete(
  "/cards/:cardId/attachments/:attachmentId",
  asyncHandler(async (req, res) => {
    const card = await getCardContext(req.params.cardId, req.user!.id);
    const attachment = await getAttachmentContext(req.params.attachmentId, req.user!.id);

    if (attachment.cardId !== card.id) {
      throw new ApiError(400, "Cette piece jointe n'appartient pas a la carte demandee.");
    }

    await prisma.cardAttachment.delete({
      where: { id: attachment.id }
    });
    await deleteStoredAttachmentFile(attachment.storageKey);

    const memberIds = await getBoardMemberIds(card.list.boardId);
    await createActivity({
      boardId: card.list.boardId,
      actorId: req.user!.id,
      cardId: card.id,
      type: ActivityType.CARD_UPDATED,
      message: `${req.user!.name} removed attachment ${attachment.fileName} from card ${card.title}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    const quota = await getBoardAttachmentQuota(card.list.boardId);

    res.status(200).json({
      success: true,
      quota
    });
  })
);

cardRouter.post(
  "/cards/:cardId/notes",
  asyncHandler(async (req, res) => {
    const payload = createCardNoteSchema.parse(req.body);
    const card = await getCardContext(req.params.cardId, req.user!.id);

    let note = await prisma.cardNote.create({
      data: {
        cardId: card.id,
        authorId: req.user!.id,
        content: payload.content
      },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            email: true
          }
        }
      }
    });

    const mentionedUserIds = await resolveMentionedMemberIds(card.list.boardId, payload.content);
    await syncNoteMentions(note.id, mentionedUserIds);

    const memberIds = await getBoardMemberIds(card.list.boardId);
    await createActivity({
      boardId: card.list.boardId,
      actorId: req.user!.id,
      cardId: card.id,
      type: ActivityType.CARD_NOTE_ADDED,
      message: `${req.user!.name} added a note to card ${card.title}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    await notifyMentionedUsers({
      boardId: card.list.boardId,
      actorId: req.user!.id,
      actorName: req.user!.name,
      cardTitle: card.title,
      mentionedUserIds
    });

    const { repository, issueNumber } = await resolveGitHubLinkContext(
      card.list.boardId,
      card.githubIssueUrl,
      card.githubIssueNumber
    );

    let githubSynced = false;
    let githubSyncWarning: string | null = null;

    if (repository && issueNumber) {
      const subscription = await getUserSubscriptionSnapshot(req.user!.id);
      if (!subscription.hasGithubAccess) {
        githubSyncWarning = githubSubscriptionWarningMessage;
      } else {
        const githubActorId = await resolveGithubSyncActorId(card.list.boardId, req.user!.id);
        if (!githubActorId) {
          githubSyncWarning =
            "Aucun membre du board n'a un compte GitHub connecte pour synchroniser les notes.";
        } else {
          try {
            const githubComment = await postIssueCommentToGithub({
              actorUserId: githubActorId,
              repository,
              issueNumber,
              noteContent: payload.content,
              authorName: req.user!.name
            });

            note = await prisma.cardNote.update({
              where: { id: note.id },
              data: {
                githubCommentId: githubComment.id,
                githubCommentUrl: githubComment.url
              },
              include: {
                author: {
                  select: {
                    id: true,
                    name: true,
                    email: true
                  }
                }
              }
            });

            githubSynced = true;
          } catch (error) {
            githubSyncWarning =
              error instanceof Error
                ? error.message
                : "Unable to sync note to linked GitHub issue.";
          }
        }
      }
    }

    res.status(201).json({
      note,
      githubSynced,
      githubSyncWarning
    });
  })
);

cardRouter.patch(
  "/notes/:noteId",
  asyncHandler(async (req, res) => {
    const payload = updateCardNoteSchema.parse(req.body);
    const note = await getNoteContext(req.params.noteId, req.user!.id);

    let updatedNote = await prisma.cardNote.update({
      where: { id: note.id },
      data: {
        content: payload.content
      },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            email: true
          }
        }
      }
    });

    const previousMentionRows = await prisma.cardNoteMention.findMany({
      where: { noteId: note.id },
      select: { userId: true }
    });
    const previouslyMentioned = new Set(previousMentionRows.map((entry) => entry.userId));
    const mentionedUserIds = await resolveMentionedMemberIds(note.card.list.boardId, payload.content);
    await syncNoteMentions(note.id, mentionedUserIds);

    const memberIds = await getBoardMemberIds(note.card.list.boardId);
    await createActivity({
      boardId: note.card.list.boardId,
      actorId: req.user!.id,
      cardId: note.cardId,
      type: ActivityType.CARD_UPDATED,
      message: `${req.user!.name} updated a note on card ${note.card.title}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    await notifyMentionedUsers({
      boardId: note.card.list.boardId,
      actorId: req.user!.id,
      actorName: req.user!.name,
      cardTitle: note.card.title,
      mentionedUserIds: mentionedUserIds.filter((userId) => !previouslyMentioned.has(userId))
    });

    const { repository, issueNumber } = await resolveGitHubLinkContext(
      note.card.list.boardId,
      note.card.githubIssueUrl,
      note.card.githubIssueNumber
    );

    let githubSynced = false;
    let githubSyncWarning: string | null = null;

    if (repository && issueNumber) {
      const subscription = await getUserSubscriptionSnapshot(req.user!.id);
      if (!subscription.hasGithubAccess) {
        githubSyncWarning = githubSubscriptionWarningMessage;
      } else {
        const githubActorId = await resolveGithubSyncActorId(note.card.list.boardId, req.user!.id);
        if (!githubActorId) {
          githubSyncWarning =
            "Aucun membre du board n'a un compte GitHub connecte pour synchroniser les notes.";
        } else {
          try {
            if (note.githubCommentId) {
              await updateIssueCommentOnGithub({
                actorUserId: githubActorId,
                repository,
                commentId: note.githubCommentId,
                noteContent: payload.content,
                authorName: req.user!.name
              });
            } else {
              const githubComment = await postIssueCommentToGithub({
                actorUserId: githubActorId,
                repository,
                issueNumber,
                noteContent: payload.content,
                authorName: req.user!.name
              });

              updatedNote = await prisma.cardNote.update({
                where: { id: note.id },
                data: {
                  githubCommentId: githubComment.id,
                  githubCommentUrl: githubComment.url
                },
                include: {
                  author: {
                    select: {
                      id: true,
                      name: true,
                      email: true
                    }
                  }
                }
              });
            }

            githubSynced = true;
          } catch (error) {
            githubSyncWarning =
              error instanceof Error
                ? error.message
                : "Unable to sync note update to linked GitHub issue.";
          }
        }
      }
    }

    res.status(200).json({
      note: updatedNote,
      githubSynced,
      githubSyncWarning
    });
  })
);

cardRouter.delete(
  "/notes/:noteId",
  asyncHandler(async (req, res) => {
    const note = await getNoteContext(req.params.noteId, req.user!.id);

    await prisma.cardNote.delete({
      where: { id: note.id }
    });

    const memberIds = await getBoardMemberIds(note.card.list.boardId);
    await createActivity({
      boardId: note.card.list.boardId,
      actorId: req.user!.id,
      cardId: note.cardId,
      type: ActivityType.CARD_UPDATED,
      message: `${req.user!.name} deleted a note on card ${note.card.title}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    const { repository } = await resolveGitHubLinkContext(
      note.card.list.boardId,
      note.card.githubIssueUrl,
      note.card.githubIssueNumber
    );

    let githubSynced = false;
    let githubSyncWarning: string | null = null;

    if (repository && note.githubCommentId) {
      const subscription = await getUserSubscriptionSnapshot(req.user!.id);
      if (!subscription.hasGithubAccess) {
        githubSyncWarning = githubSubscriptionWarningMessage;
      } else {
        const githubActorId = await resolveGithubSyncActorId(note.card.list.boardId, req.user!.id);
        if (!githubActorId) {
          githubSyncWarning =
            "Aucun membre du board n'a un compte GitHub connecte pour synchroniser les notes.";
        } else {
          try {
            await deleteIssueCommentOnGithub({
              actorUserId: githubActorId,
              repository,
              commentId: note.githubCommentId
            });
            githubSynced = true;
          } catch (error) {
            githubSyncWarning =
              error instanceof Error
                ? error.message
                : "Unable to delete linked GitHub comment.";
          }
        }
      }
    }

    res.status(200).json({
      success: true,
      githubSynced,
      githubSyncWarning
    });
  })
);

cardRouter.delete(
  "/cards/:cardId",
  asyncHandler(async (req, res) => {
    const card = await getCardContext(req.params.cardId, req.user!.id);
    const attachments = await prisma.cardAttachment.findMany({
      where: { cardId: card.id },
      select: { storageKey: true }
    });

    await prisma.card.delete({
      where: { id: card.id }
    });
    await Promise.all(attachments.map((attachment) => deleteStoredAttachmentFile(attachment.storageKey)));

    const memberIds = await getBoardMemberIds(card.list.boardId);
    await createActivity({
      boardId: card.list.boardId,
      actorId: req.user!.id,
      listId: card.listId,
      type: ActivityType.CARD_DELETED,
      message: `${req.user!.name} deleted card ${card.title}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(204).send();
  })
);

cardRouter.post(
  "/cards/:cardId/assignees",
  asyncHandler(async (req, res) => {
    const payload = createAssigneeSchema.parse(req.body);
    const card = await getCardContext(req.params.cardId, req.user!.id);

    await requireBoardMembership(card.list.boardId, payload.userId);

    const assignment = await prisma.cardAssignee.upsert({
      where: {
        cardId_userId: {
          cardId: card.id,
          userId: payload.userId
        }
      },
      create: {
        cardId: card.id,
        userId: payload.userId
      },
      update: {}
    });

    const memberIds = await getBoardMemberIds(card.list.boardId);
    await createActivity({
      boardId: card.list.boardId,
      actorId: req.user!.id,
      cardId: card.id,
      type: ActivityType.CARD_ASSIGNED,
      message: `${req.user!.name} assigned a member to card ${card.title}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    const { githubSynced, githubSyncWarning } = await syncCardAssigneesToGithubIfLinked({
      cardId: card.id,
      boardId: card.list.boardId,
      githubIssueUrl: card.githubIssueUrl,
      githubIssueNumber: card.githubIssueNumber,
      preferredActorUserId: req.user!.id
    });

    res.status(200).json({ assignment, githubSynced, githubSyncWarning });
  })
);

cardRouter.delete(
  "/cards/:cardId/assignees/:userId",
  asyncHandler(async (req, res) => {
    const card = await getCardContext(req.params.cardId, req.user!.id);

    await prisma.cardAssignee.deleteMany({
      where: {
        cardId: card.id,
        userId: req.params.userId
      }
    });

    const memberIds = await getBoardMemberIds(card.list.boardId);
    await createActivity({
      boardId: card.list.boardId,
      actorId: req.user!.id,
      cardId: card.id,
      type: ActivityType.CARD_UNASSIGNED,
      message: `${req.user!.name} removed a member from card ${card.title}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    const { githubSynced, githubSyncWarning } = await syncCardAssigneesToGithubIfLinked({
      cardId: card.id,
      boardId: card.list.boardId,
      githubIssueUrl: card.githubIssueUrl,
      githubIssueNumber: card.githubIssueNumber,
      preferredActorUserId: req.user!.id
    });

    res.status(200).json({
      success: true,
      githubSynced,
      githubSyncWarning
    });
  })
);

cardRouter.post(
  "/cards/:cardId/labels",
  asyncHandler(async (req, res) => {
    const payload = attachLabelSchema.parse(req.body);
    const card = await getCardContext(req.params.cardId, req.user!.id);

    let labelId = payload.labelId;

    if (!labelId) {
      await requireBoardPermission(card.list.boardId, req.user!.id, "canManageLabels");
      const label = await prisma.label.upsert({
        where: {
          boardId_name: {
            boardId: card.list.boardId,
            name: payload.name!
          }
        },
        create: {
          boardId: card.list.boardId,
          name: payload.name!,
          color: payload.color ?? "#2563eb"
        },
        update: {
          color: payload.color ?? "#2563eb"
        }
      });
      labelId = label.id;

      const memberIds = await getBoardMemberIds(card.list.boardId);
      await createActivity({
        boardId: card.list.boardId,
        actorId: req.user!.id,
        cardId: card.id,
        type: ActivityType.LABEL_CREATED,
        message: `${req.user!.name} created label ${label.name}.`,
        notifyMemberIds: memberIds,
        excludeUserIds: [req.user!.id]
      });
    } else {
      const label = await prisma.label.findUnique({
        where: { id: labelId },
        select: { id: true, boardId: true }
      });
      if (!label || label.boardId !== card.list.boardId) {
        throw new ApiError(400, "Label must belong to the same board.");
      }
    }

    await prisma.cardLabel.upsert({
      where: {
        cardId_labelId: {
          cardId: card.id,
          labelId
        }
      },
      create: {
        cardId: card.id,
        labelId
      },
      update: {}
    });

    const memberIds = await getBoardMemberIds(card.list.boardId);
    await createActivity({
      boardId: card.list.boardId,
      actorId: req.user!.id,
      cardId: card.id,
      type: ActivityType.LABEL_ATTACHED,
      message: `${req.user!.name} attached a label to card ${card.title}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    const cardWithLabels = await prisma.card.findUnique({
      where: { id: card.id },
      include: {
        labels: {
          include: {
            label: true
          }
        }
      }
    });

    res.status(200).json({ card: cardWithLabels });
  })
);

cardRouter.delete(
  "/cards/:cardId/labels/:labelId",
  asyncHandler(async (req, res) => {
    const card = await getCardContext(req.params.cardId, req.user!.id);

    await prisma.cardLabel.deleteMany({
      where: {
        cardId: card.id,
        labelId: req.params.labelId
      }
    });

    const memberIds = await getBoardMemberIds(card.list.boardId);
    await createActivity({
      boardId: card.list.boardId,
      actorId: req.user!.id,
      cardId: card.id,
      type: ActivityType.LABEL_DETACHED,
      message: `${req.user!.name} removed a label from card ${card.title}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(204).send();
  })
);

cardRouter.post(
  "/cards/:cardId/checklists",
  asyncHandler(async (req, res) => {
    const payload = createChecklistSchema.parse(req.body);
    const card = await getCardContext(req.params.cardId, req.user!.id);

    const lastChecklist = await prisma.checklist.findFirst({
      where: { cardId: card.id },
      orderBy: { position: "desc" },
      select: { position: true }
    });

    const checklist = await prisma.checklist.create({
      data: {
        cardId: card.id,
        title: payload.title,
        position: (lastChecklist?.position ?? 0) + 1024
      },
      include: {
        items: {
          orderBy: { position: "asc" }
        }
      }
    });

    const memberIds = await getBoardMemberIds(card.list.boardId);
    await createActivity({
      boardId: card.list.boardId,
      actorId: req.user!.id,
      cardId: card.id,
      type: ActivityType.CHECKLIST_CREATED,
      message: `${req.user!.name} added checklist ${checklist.title} to card ${card.title}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(201).json({ checklist });
  })
);

cardRouter.patch(
  "/checklists/:checklistId",
  asyncHandler(async (req, res) => {
    const payload = updateChecklistSchema.parse(req.body);

    const checklist = await prisma.checklist.findUnique({
      where: { id: req.params.checklistId },
      include: {
        card: {
          include: {
            list: {
              select: {
                boardId: true
              }
            }
          }
        }
      }
    });

    if (!checklist) {
      throw new ApiError(404, "Checklist not found.");
    }

    await requireBoardPermission(checklist.card.list.boardId, req.user!.id, "canManageCards");

    const updated = await prisma.checklist.update({
      where: { id: checklist.id },
      data: {
        title: payload.title,
        ...(payload.position !== undefined ? { position: payload.position } : {})
      },
      include: {
        items: {
          orderBy: { position: "asc" }
        }
      }
    });

    const memberIds = await getBoardMemberIds(checklist.card.list.boardId);
    await createActivity({
      boardId: checklist.card.list.boardId,
      actorId: req.user!.id,
      cardId: checklist.cardId,
      type: ActivityType.CHECKLIST_UPDATED,
      message: `${req.user!.name} updated checklist ${updated.title}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(200).json({ checklist: updated });
  })
);

cardRouter.delete(
  "/checklists/:checklistId",
  asyncHandler(async (req, res) => {
    const checklist = await prisma.checklist.findUnique({
      where: { id: req.params.checklistId },
      include: {
        card: {
          include: {
            list: {
              select: {
                boardId: true
              }
            }
          }
        }
      }
    });

    if (!checklist) {
      throw new ApiError(404, "Checklist not found.");
    }

    await requireBoardPermission(checklist.card.list.boardId, req.user!.id, "canManageCards");

    await prisma.checklist.delete({
      where: { id: checklist.id }
    });

    const memberIds = await getBoardMemberIds(checklist.card.list.boardId);
    await createActivity({
      boardId: checklist.card.list.boardId,
      actorId: req.user!.id,
      cardId: checklist.cardId,
      type: ActivityType.CHECKLIST_DELETED,
      message: `${req.user!.name} deleted checklist ${checklist.title}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(204).send();
  })
);

cardRouter.post(
  "/checklists/:checklistId/items",
  asyncHandler(async (req, res) => {
    const payload = createChecklistItemSchema.parse(req.body);

    const checklist = await prisma.checklist.findUnique({
      where: { id: req.params.checklistId },
      include: {
        card: {
          include: {
            list: {
              select: {
                boardId: true
              }
            }
          }
        }
      }
    });

    if (!checklist) {
      throw new ApiError(404, "Checklist not found.");
    }

    await requireBoardPermission(checklist.card.list.boardId, req.user!.id, "canManageCards");

    const lastItem = await prisma.checklistItem.findFirst({
      where: { checklistId: checklist.id },
      orderBy: { position: "desc" },
      select: { position: true }
    });

    const item = await prisma.checklistItem.create({
      data: {
        checklistId: checklist.id,
        title: payload.title,
        position: (lastItem?.position ?? 0) + 1024
      }
    });

    const memberIds = await getBoardMemberIds(checklist.card.list.boardId);
    await createActivity({
      boardId: checklist.card.list.boardId,
      actorId: req.user!.id,
      cardId: checklist.cardId,
      type: ActivityType.CHECKLIST_ITEM_CREATED,
      message: `${req.user!.name} added checklist item ${item.title}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(201).json({ item });
  })
);

cardRouter.patch(
  "/checklist-items/:itemId",
  asyncHandler(async (req, res) => {
    const payload = updateChecklistItemSchema.parse(req.body);

    const item = await prisma.checklistItem.findUnique({
      where: { id: req.params.itemId },
      include: {
        checklist: {
          include: {
            card: {
              include: {
                list: {
                  select: {
                    boardId: true
                  }
                }
              }
            }
          }
        }
      }
    });

    if (!item) {
      throw new ApiError(404, "Checklist item not found.");
    }

    await requireBoardPermission(item.checklist.card.list.boardId, req.user!.id, "canManageCards");

    const updated = await prisma.checklistItem.update({
      where: { id: item.id },
      data: {
        ...(payload.title !== undefined ? { title: payload.title } : {}),
        ...(payload.completed !== undefined ? { completed: payload.completed } : {}),
        ...(payload.position !== undefined ? { position: payload.position } : {})
      }
    });

    const memberIds = await getBoardMemberIds(item.checklist.card.list.boardId);
    await createActivity({
      boardId: item.checklist.card.list.boardId,
      actorId: req.user!.id,
      cardId: item.checklist.cardId,
      type: ActivityType.CHECKLIST_ITEM_UPDATED,
      message: `${req.user!.name} updated checklist item ${updated.title}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(200).json({ item: updated });
  })
);

cardRouter.delete(
  "/checklist-items/:itemId",
  asyncHandler(async (req, res) => {
    const item = await prisma.checklistItem.findUnique({
      where: { id: req.params.itemId },
      include: {
        checklist: {
          include: {
            card: {
              include: {
                list: {
                  select: {
                    boardId: true
                  }
                }
              }
            }
          }
        }
      }
    });

    if (!item) {
      throw new ApiError(404, "Checklist item not found.");
    }

    await requireBoardPermission(item.checklist.card.list.boardId, req.user!.id, "canManageCards");

    await prisma.checklistItem.delete({
      where: {
        id: item.id
      }
    });

    const memberIds = await getBoardMemberIds(item.checklist.card.list.boardId);
    await createActivity({
      boardId: item.checklist.card.list.boardId,
      actorId: req.user!.id,
      cardId: item.checklist.cardId,
      type: ActivityType.CHECKLIST_ITEM_DELETED,
      message: `${req.user!.name} deleted checklist item ${item.title}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(204).send();
  })
);

export { cardRouter };
