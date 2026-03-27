import { BoardRole } from "@prisma/client";
import { prisma } from "../src/prisma.js";
import { hashPassword } from "../src/utils/password.js";

async function main() {
  const demoPassword = await hashPassword("Demo1234!");
  const proPeriodEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

  const owner = await prisma.user.upsert({
    where: { email: "owner@demo.com" },
    update: {
      subscriptionPlan: "PRO",
      subscriptionStatus: "ACTIVE",
      subscriptionCurrentPeriodEnd: proPeriodEnd,
      subscriptionCancelAtPeriodEnd: false
    },
    create: {
      email: "owner@demo.com",
      name: "Owner Demo",
      passwordHash: demoPassword,
      subscriptionPlan: "PRO",
      subscriptionStatus: "ACTIVE",
      subscriptionCurrentPeriodEnd: proPeriodEnd,
      subscriptionCancelAtPeriodEnd: false
    }
  });

  const member = await prisma.user.upsert({
    where: { email: "member@demo.com" },
    update: {
      subscriptionPlan: "FREE",
      subscriptionStatus: "INACTIVE",
      subscriptionCurrentPeriodEnd: null,
      subscriptionCancelAtPeriodEnd: false
    },
    create: {
      email: "member@demo.com",
      name: "Member Demo",
      passwordHash: demoPassword,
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

  const board = await prisma.board.upsert({
    where: {
      id: "demo-board"
    },
    update: {},
    create: {
      id: "demo-board",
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
