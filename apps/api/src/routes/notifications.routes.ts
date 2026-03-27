import { Router } from "express";
import { asyncHandler } from "../lib/async-handler.js";
import { requireAuth } from "../middleware/auth.js";
import { prisma } from "../prisma.js";

const notificationRouter = Router();

notificationRouter.use(requireAuth);

notificationRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const [notifications, unreadCount] = await prisma.$transaction([
      prisma.notification.findMany({
        where: {
          userId: req.user!.id
        },
        orderBy: {
          createdAt: "desc"
        },
        take: 100,
        select: {
          id: true,
          message: true,
          createdAt: true,
          readAt: true
        }
      }),
      prisma.notification.count({
        where: {
          userId: req.user!.id,
          readAt: null
        }
      })
    ]);

    res.status(200).json({
      notifications,
      unreadCount
    });
  })
);

notificationRouter.post(
  "/:notificationId/read",
  asyncHandler(async (req, res) => {
    const notification = await prisma.notification.updateMany({
      where: {
        id: req.params.notificationId,
        userId: req.user!.id,
        readAt: null
      },
      data: {
        readAt: new Date()
      }
    });

    res.status(200).json({ updated: notification.count });
  })
);

notificationRouter.post(
  "/read-all",
  asyncHandler(async (req, res) => {
    const updated = await prisma.notification.updateMany({
      where: {
        userId: req.user!.id,
        readAt: null
      },
      data: {
        readAt: new Date()
      }
    });

    res.status(200).json({ updated: updated.count });
  })
);

export { notificationRouter };
