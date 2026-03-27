ALTER TABLE "BoardMember"
ADD COLUMN "customRoleId" TEXT;

CREATE TABLE "BoardCustomRole" (
    "id" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "baseRole" "BoardRole" NOT NULL DEFAULT 'MEMBER',
    "canManageBoardSettings" BOOLEAN NOT NULL DEFAULT false,
    "canManageMembers" BOOLEAN NOT NULL DEFAULT false,
    "canManageRoles" BOOLEAN NOT NULL DEFAULT false,
    "canManageLists" BOOLEAN NOT NULL DEFAULT false,
    "canManageCards" BOOLEAN NOT NULL DEFAULT false,
    "canManageLabels" BOOLEAN NOT NULL DEFAULT false,
    "canManageGithub" BOOLEAN NOT NULL DEFAULT false,
    "canDeleteBoard" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BoardCustomRole_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BoardCustomRole_boardId_name_key" ON "BoardCustomRole"("boardId", "name");
CREATE INDEX "BoardCustomRole_boardId_idx" ON "BoardCustomRole"("boardId");
CREATE INDEX "BoardMember_customRoleId_idx" ON "BoardMember"("customRoleId");

ALTER TABLE "BoardCustomRole"
ADD CONSTRAINT "BoardCustomRole_boardId_fkey"
FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "BoardMember"
ADD CONSTRAINT "BoardMember_customRoleId_fkey"
FOREIGN KEY ("customRoleId") REFERENCES "BoardCustomRole"("id") ON DELETE SET NULL ON UPDATE CASCADE;
