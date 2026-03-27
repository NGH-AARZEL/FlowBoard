import { ActivityType, type Prisma } from "@prisma/client";
import { prisma } from "../prisma.js";

interface CreateActivityArgs {
  boardId: string;
  actorId?: string;
  listId?: string;
  cardId?: string;
  type: ActivityType;
  message: string;
  metadata?: Prisma.InputJsonValue;
  notifyMemberIds?: string[];
  excludeUserIds?: string[];
}

export const createActivity = async ({
  boardId,
  actorId,
  listId,
  cardId,
  type,
  message,
  metadata,
  notifyMemberIds,
  excludeUserIds = []
}: CreateActivityArgs) => {
  const activity = await prisma.activity.create({
    data: {
      boardId,
      actorId,
      listId,
      cardId,
      type,
      message,
      metadata
    }
  });

  if (notifyMemberIds && notifyMemberIds.length > 0) {
    const recipients = notifyMemberIds.filter((id) => !excludeUserIds.includes(id));
    if (recipients.length > 0) {
      await prisma.notification.createMany({
        data: recipients.map((userId) => ({
          userId,
          boardId,
          activityId: activity.id,
          message
        }))
      });
    }
  }

  return activity;
};

export const getBoardMemberIds = async (boardId: string): Promise<string[]> => {
  const members = await prisma.boardMember.findMany({
    where: { boardId },
    select: { userId: true }
  });

  return members.map((member) => member.userId);
};
