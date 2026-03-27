import { ActivityType } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../lib/async-handler.js";
import { ApiError } from "../lib/api-error.js";
import { requireAuth } from "../middleware/auth.js";
import { prisma } from "../prisma.js";
import { requireBoardPermission } from "../services/board-access.service.js";
import { createActivity, getBoardMemberIds } from "../services/activity.service.js";

const listRouter = Router();

const updateListSchema = z.object({
  title: z.string().min(1).max(120).optional(),
  position: z.number().optional()
});

listRouter.use(requireAuth);

listRouter.patch(
  "/:listId",
  asyncHandler(async (req, res) => {
    const payload = updateListSchema.parse(req.body);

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

    await requireBoardPermission(list.boardId, req.user!.id, "canManageLists");

    const updated = await prisma.boardList.update({
      where: { id: list.id },
      data: {
        ...(payload.title !== undefined ? { title: payload.title } : {}),
        ...(payload.position !== undefined ? { position: payload.position } : {})
      }
    });

    const memberIds = await getBoardMemberIds(list.boardId);
    await createActivity({
      boardId: list.boardId,
      actorId: req.user!.id,
      listId: list.id,
      type: ActivityType.LIST_UPDATED,
      message: `${req.user!.name} updated list ${updated.title}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(200).json({ list: updated });
  })
);

listRouter.delete(
  "/:listId",
  asyncHandler(async (req, res) => {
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

    await requireBoardPermission(list.boardId, req.user!.id, "canManageLists");

    await prisma.boardList.delete({
      where: { id: list.id }
    });

    const memberIds = await getBoardMemberIds(list.boardId);
    await createActivity({
      boardId: list.boardId,
      actorId: req.user!.id,
      type: ActivityType.LIST_DELETED,
      message: `${req.user!.name} deleted list ${list.title}.`,
      notifyMemberIds: memberIds,
      excludeUserIds: [req.user!.id]
    });

    res.status(204).send();
  })
);

export { listRouter };
