import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../lib/async-handler.js";
import { ApiError } from "../lib/api-error.js";
import { requireAuth } from "../middleware/auth.js";
import { prisma } from "../prisma.js";
import {
  ensureDefaultWorkspaceForUser,
  getWorkspaceQuotaForUser,
  requireWorkspaceCreationSlot
} from "../services/workspace.service.js";

const workspaceRouter = Router();

const createWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(240).optional().or(z.literal(""))
});

workspaceRouter.use(requireAuth);

workspaceRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        name: true,
        subscriptionPlan: true
      }
    });

    if (!user) {
      throw new ApiError(404, "User not found.");
    }

    await ensureDefaultWorkspaceForUser(user);

    const [workspaces, quota] = await Promise.all([
      prisma.workspace.findMany({
        where: { ownerId: user.id },
        orderBy: [{ createdAt: "asc" }],
        include: {
          _count: {
            select: {
              boards: true
            }
          }
        }
      }),
      getWorkspaceQuotaForUser(user)
    ]);

    res.status(200).json({ workspaces, quota });
  })
);

workspaceRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const payload = createWorkspaceSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        subscriptionPlan: true
      }
    });

    if (!user) {
      throw new ApiError(404, "User not found.");
    }

    await requireWorkspaceCreationSlot(user);

    const workspace = await prisma.workspace.create({
      data: {
        ownerId: user.id,
        name: payload.name,
        description: payload.description || null
      },
      include: {
        _count: {
          select: {
            boards: true
          }
        }
      }
    });

    const quota = await getWorkspaceQuotaForUser(user);

    res.status(201).json({ workspace, quota });
  })
);

export { workspaceRouter };
