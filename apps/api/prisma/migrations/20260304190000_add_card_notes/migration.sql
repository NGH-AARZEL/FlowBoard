-- AlterEnum
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'CARD_NOTE_ADDED';

-- CreateTable
CREATE TABLE "CardNote" (
  "id" TEXT NOT NULL,
  "cardId" TEXT NOT NULL,
  "authorId" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CardNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CardNote_cardId_createdAt_idx" ON "CardNote"("cardId", "createdAt");

-- AddForeignKey
ALTER TABLE "CardNote"
  ADD CONSTRAINT "CardNote_cardId_fkey"
  FOREIGN KEY ("cardId") REFERENCES "Card"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardNote"
  ADD CONSTRAINT "CardNote_authorId_fkey"
  FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
