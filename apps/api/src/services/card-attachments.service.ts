import { SubscriptionPlan, SubscriptionStatus } from "@prisma/client";
import multer from "multer";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ApiError } from "../lib/api-error.js";
import { prisma } from "../prisma.js";

const gibibyte = 1024 * 1024 * 1024;
const activePaidStatuses = new Set<SubscriptionStatus>([
  SubscriptionStatus.ACTIVE,
  SubscriptionStatus.TRIALING
]);

const boardAttachmentPlanLimits: Record<SubscriptionPlan, number> = {
  FREE: 1 * gibibyte,
  PRO: 15 * gibibyte,
  TEAM: 100 * gibibyte
};

const attachmentStorageRoot = fileURLToPath(
  new URL("../../uploads/card-attachments/", import.meta.url)
);

export interface BoardAttachmentQuotaSnapshot {
  plan: SubscriptionPlan;
  limitBytes: number;
  usedBytes: number;
  remainingBytes: number;
}

export const getBoardAttachmentLimitBytesForPlan = (plan: SubscriptionPlan): number => {
  return boardAttachmentPlanLimits[plan];
};

export const resolveEffectiveAttachmentPlan = (subscription: {
  subscriptionPlan: SubscriptionPlan;
  subscriptionStatus: SubscriptionStatus;
  subscriptionCurrentPeriodEnd: Date | null;
}): SubscriptionPlan => {
  if (
    subscription.subscriptionPlan !== SubscriptionPlan.PRO &&
    subscription.subscriptionPlan !== SubscriptionPlan.TEAM
  ) {
    return SubscriptionPlan.FREE;
  }

  if (!activePaidStatuses.has(subscription.subscriptionStatus)) {
    return SubscriptionPlan.FREE;
  }

  if (
    subscription.subscriptionCurrentPeriodEnd !== null &&
    subscription.subscriptionCurrentPeriodEnd.getTime() <= Date.now()
  ) {
    return SubscriptionPlan.FREE;
  }

  return subscription.subscriptionPlan;
};

export const buildBoardAttachmentQuotaSnapshot = (input: {
  plan: SubscriptionPlan;
  usedBytes: number;
}): BoardAttachmentQuotaSnapshot => {
  const limitBytes = getBoardAttachmentLimitBytesForPlan(input.plan);

  return {
    plan: input.plan,
    limitBytes,
    usedBytes: input.usedBytes,
    remainingBytes: Math.max(limitBytes - input.usedBytes, 0)
  };
};

export const getBoardAttachmentQuota = async (
  boardId: string
): Promise<BoardAttachmentQuotaSnapshot> => {
  const [board, aggregate] = await prisma.$transaction([
    prisma.board.findUnique({
      where: { id: boardId },
      select: {
        owner: {
          select: {
            subscriptionPlan: true,
            subscriptionStatus: true,
            subscriptionCurrentPeriodEnd: true
          }
        }
      }
    }),
    prisma.cardAttachment.aggregate({
      where: { boardId },
      _sum: {
        sizeBytes: true
      }
    })
  ]);

  if (!board?.owner) {
    throw new ApiError(404, "Board introuvable.");
  }

  const usedBytes = Number(aggregate._sum.sizeBytes ?? 0n);
  const plan = resolveEffectiveAttachmentPlan(board.owner);

  return buildBoardAttachmentQuotaSnapshot({
    plan,
    usedBytes
  });
};

export const ensureBoardAttachmentCapacity = async (
  boardId: string,
  incomingBytes: number
): Promise<BoardAttachmentQuotaSnapshot> => {
  const quota = await getBoardAttachmentQuota(boardId);

  if (incomingBytes > quota.remainingBytes) {
    throw new ApiError(
      403,
      `Quota de stockage atteint pour ce board. Plan ${quota.plan}: ${quota.limitBytes} octets max.`
    );
  }

  return quota;
};

const safeExtension = (fileName: string): string => {
  const extension = path.extname(fileName).toLowerCase().replace(/[^a-z0-9.]/g, "");
  return extension.slice(0, 20);
};

const buildAttachmentStorageKey = (fileName: string): string => {
  return `${Date.now()}-${randomUUID()}${safeExtension(fileName)}`;
};

export const ensureAttachmentStorageRoot = async (): Promise<void> => {
  await fs.mkdir(attachmentStorageRoot, { recursive: true });
};

export const getStoredAttachmentPath = (storageKey: string): string => {
  return path.join(attachmentStorageRoot, storageKey);
};

export const deleteStoredAttachmentFile = async (storageKey: string): Promise<void> => {
  await fs.rm(getStoredAttachmentPath(storageKey), {
    force: true
  });
};

export const cardAttachmentUploadMiddleware = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => {
      void ensureAttachmentStorageRoot()
        .then(() => callback(null, attachmentStorageRoot))
        .catch((error) => callback(error as Error, attachmentStorageRoot));
    },
    filename: (_req, file, callback) => {
      callback(null, buildAttachmentStorageKey(file.originalname));
    }
  }),
  limits: {
    files: 1,
    fileSize: boardAttachmentPlanLimits.TEAM
  }
});

export const serializeCardAttachment = (attachment: {
  id: string;
  cardId: string;
  boardId: string;
  createdById: string;
  fileName: string;
  mimeType: string;
  sizeBytes: bigint;
  createdAt: Date;
}) => ({
  id: attachment.id,
  cardId: attachment.cardId,
  boardId: attachment.boardId,
  createdById: attachment.createdById,
  fileName: attachment.fileName,
  mimeType: attachment.mimeType,
  sizeBytes: Number(attachment.sizeBytes),
  createdAt: attachment.createdAt.toISOString(),
  isImage: attachment.mimeType.toLowerCase().startsWith("image/")
});

export const serializeCardWithAttachments = <
  T extends {
    attachments: Array<{
      id: string;
      cardId: string;
      boardId: string;
      createdById: string;
      fileName: string;
      mimeType: string;
      sizeBytes: bigint;
      createdAt: Date;
    }>;
  }
>(
  card: T
): T & { attachments: Array<ReturnType<typeof serializeCardAttachment>> } =>
  ({
    ...card,
    attachments: card.attachments.map((attachment) => serializeCardAttachment(attachment))
  }) as T & { attachments: Array<ReturnType<typeof serializeCardAttachment>> };

export const serializeBoardWithAttachments = <
  T extends {
    lists: Array<{
      cards: Array<{
        attachments: Array<{
          id: string;
          cardId: string;
          boardId: string;
          createdById: string;
          fileName: string;
          mimeType: string;
          sizeBytes: bigint;
          createdAt: Date;
        }>;
      }>;
    }>;
  }
>(
  board: T
): T => ({
  ...board,
  lists: board.lists.map((list) => ({
    ...list,
    cards: list.cards.map((card) => serializeCardWithAttachments(card))
  }))
}) as T;
