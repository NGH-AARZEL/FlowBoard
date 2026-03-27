-- AlterTable
ALTER TABLE "Board"
  ADD COLUMN IF NOT EXISTS "githubOpenListId" TEXT,
  ADD COLUMN IF NOT EXISTS "githubClosedListId" TEXT;
