-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "NoteSource" AS ENUM ('FLOWBOARD', 'GITHUB');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- AlterTable
ALTER TABLE "CardNote"
  ADD COLUMN IF NOT EXISTS "source" "NoteSource" NOT NULL DEFAULT 'FLOWBOARD',
  ADD COLUMN IF NOT EXISTS "githubCommentId" TEXT,
  ADD COLUMN IF NOT EXISTS "githubCommentUrl" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "CardNoteMention" (
  "noteId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CardNoteMention_pkey" PRIMARY KEY ("noteId", "userId")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CardNoteMention_userId_idx" ON "CardNoteMention"("userId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CardNote_githubCommentId_key" ON "CardNote"("githubCommentId");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "CardNoteMention"
    ADD CONSTRAINT "CardNoteMention_noteId_fkey"
    FOREIGN KEY ("noteId") REFERENCES "CardNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "CardNoteMention"
    ADD CONSTRAINT "CardNoteMention_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
