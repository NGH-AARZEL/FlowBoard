import bcrypt from "bcryptjs";
import { BoardRole, PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const demoPassword = await bcrypt.hash("Demo1234!", 12);
  const proPeriodEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

  const owner = await prisma.user.upsert({
    where: { email: "owner@demo.com" },
    update: {
      emailVerifiedAt: new Date(),
      subscriptionPlan: "PRO",
      subscriptionStatus: "ACTIVE",
      subscriptionCurrentPeriodEnd: proPeriodEnd,
      subscriptionCancelAtPeriodEnd: false
    },
    create: {
      email: "owner@demo.com",
      name: "Owner Demo",
      passwordHash: demoPassword,
      emailVerifiedAt: new Date(),
      subscriptionPlan: "PRO",
      subscriptionStatus: "ACTIVE",
      subscriptionCurrentPeriodEnd: proPeriodEnd,
      subscriptionCancelAtPeriodEnd: false
    }
  });

  const member = await prisma.user.upsert({
    where: { email: "member@demo.com" },
    update: {
      emailVerifiedAt: new Date(),
      subscriptionPlan: "FREE",
      subscriptionStatus: "INACTIVE",
      subscriptionCurrentPeriodEnd: null,
      subscriptionCancelAtPeriodEnd: false
    },
    create: {
      email: "member@demo.com",
      name: "Member Demo",
      passwordHash: demoPassword,
      emailVerifiedAt: new Date(),
      subscriptionPlan: "FREE",
      subscriptionStatus: "INACTIVE",
      subscriptionCurrentPeriodEnd: null,
      subscriptionCancelAtPeriodEnd: false
    }
  });

  const workspace = await prisma.workspace.upsert({
    where: { id: "demo-workspace" },
    update: {
      name: "Espace Demo",
      description: "Workspace de demonstration",
      ownerId: owner.id
    },
    create: {
      id: "demo-workspace",
      name: "Espace Demo",
      description: "Workspace de demonstration",
      ownerId: owner.id
    }
  });

  const existingBoard = await prisma.board.findFirst({
    where: { title: "Roadmap Produit", ownerId: owner.id }
  });

  if (existingBoard) {
    console.log("Seed already exists", { boardId: existingBoard.id });
    return;
  }

  const board = await prisma.board.create({
    data: {
      title: "Roadmap Produit",
      description: "Board de démonstration",
      workspaceId: workspace.id,
      ownerId: owner.id,
      members: {
        createMany: {
          data: [
            { userId: owner.id, role: BoardRole.OWNER },
            { userId: member.id, role: BoardRole.MEMBER }
          ]
        }
      },
      lists: {
        create: [
          { title: "Backlog", position: 1024 },
          { title: "In Progress", position: 2048 },
          { title: "Done", position: 3072 }
        ]
      }
    }
  });

  console.log("Seed complete", { boardId: board.id });
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
