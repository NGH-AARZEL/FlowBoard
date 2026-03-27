import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../lib/async-handler.js";
import { requireAuth } from "../middleware/auth.js";
import { prisma } from "../prisma.js";
import { requireBoardMembership } from "../services/board-access.service.js";

const activityRouter = Router();

const querySchema = z.object({
  limit: z.coerce.number().min(1).max(200).optional()
});

activityRouter.use(requireAuth);

activityRouter.get(
  "/boards/:boardId/activities",
  asyncHandler(async (req, res) => {
    const payload = querySchema.parse(req.query);
    await requireBoardMembership(req.params.boardId, req.user!.id);

    const activities = await prisma.activity.findMany({
      where: {
        boardId: req.params.boardId
      },
      take: payload.limit ?? 50,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        type: true,
        message: true,
        createdAt: true,
        actor: {
          select: {
            id: true,
            name: true,
            email: true
          }
        }
      }
    });

    res.status(200).json({ activities });
  })
);

export { activityRouter };
