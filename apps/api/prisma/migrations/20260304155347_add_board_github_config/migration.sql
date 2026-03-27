-- AlterTable
ALTER TABLE "Board" ADD COLUMN     "githubEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "githubRepository" TEXT;
