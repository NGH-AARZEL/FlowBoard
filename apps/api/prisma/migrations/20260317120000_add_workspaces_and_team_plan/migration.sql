CREATE TYPE "SubscriptionPlan_new" AS ENUM ('FREE', 'PRO', 'TEAM');

ALTER TABLE "User"
ALTER COLUMN "subscriptionPlan" DROP DEFAULT;

ALTER TABLE "User"
ALTER COLUMN "subscriptionPlan" TYPE "SubscriptionPlan_new"
USING ("subscriptionPlan"::text::"SubscriptionPlan_new");

ALTER TYPE "SubscriptionPlan" RENAME TO "SubscriptionPlan_old";
ALTER TYPE "SubscriptionPlan_new" RENAME TO "SubscriptionPlan";
DROP TYPE "SubscriptionPlan_old";

ALTER TABLE "User"
ALTER COLUMN "subscriptionPlan" SET DEFAULT 'FREE';

CREATE TABLE "Workspace" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "ownerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Workspace_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Board"
ADD COLUMN "workspaceId" TEXT;

INSERT INTO "Workspace" ("id", "name", "description", "ownerId", "createdAt", "updatedAt")
SELECT
    'ws_' || substr(md5("id" || random()::text || clock_timestamp()::text), 1, 24),
    'Espace personnel',
    'Workspace principal de ' || "name" || '.',
    "id",
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "User";

UPDATE "Board" AS b
SET "workspaceId" = w."id"
FROM "Workspace" AS w
WHERE w."ownerId" = b."ownerId";

ALTER TABLE "Board"
ALTER COLUMN "workspaceId" SET NOT NULL;

CREATE INDEX "Workspace_ownerId_updatedAt_idx" ON "Workspace"("ownerId", "updatedAt");
CREATE INDEX "Board_workspaceId_updatedAt_idx" ON "Board"("workspaceId", "updatedAt");

ALTER TABLE "Workspace"
ADD CONSTRAINT "Workspace_ownerId_fkey"
FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Board"
ADD CONSTRAINT "Board_workspaceId_fkey"
FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
