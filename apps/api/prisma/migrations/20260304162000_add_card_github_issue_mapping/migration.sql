-- AlterTable
ALTER TABLE "Card" ADD COLUMN     "githubIssueId" TEXT,
ADD COLUMN     "githubIssueNumber" INTEGER,
ADD COLUMN     "githubIssueUrl" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Card_githubIssueId_key" ON "Card"("githubIssueId");

