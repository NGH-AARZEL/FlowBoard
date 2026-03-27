-- CreateEnum
CREATE TYPE "LicenseProduct" AS ENUM ('TEAM_SELF_HOSTED');

-- CreateEnum
CREATE TYPE "LicenseBillingCycle" AS ENUM ('MONTHLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "LicenseStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'REVOKED');

-- CreateTable
CREATE TABLE "License" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "product" "LicenseProduct" NOT NULL DEFAULT 'TEAM_SELF_HOSTED',
    "billingCycle" "LicenseBillingCycle" NOT NULL,
    "status" "LicenseStatus" NOT NULL DEFAULT 'ACTIVE',
    "label" TEXT NOT NULL,
    "companyName" TEXT,
    "contactEmail" TEXT,
    "seats" INTEGER,
    "notes" TEXT,
    "licenseKeyHash" TEXT NOT NULL,
    "keyPreview" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastValidatedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "License_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LicenseActivation" (
    "id" TEXT NOT NULL,
    "licenseId" TEXT NOT NULL,
    "instanceName" TEXT NOT NULL,
    "hostname" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "activatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastValidatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LicenseActivation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "License_licenseKeyHash_key" ON "License"("licenseKeyHash");

-- CreateIndex
CREATE INDEX "License_ownerId_createdAt_idx" ON "License"("ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "License_status_expiresAt_idx" ON "License"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "LicenseActivation_licenseId_fingerprint_key" ON "LicenseActivation"("licenseId", "fingerprint");

-- CreateIndex
CREATE INDEX "LicenseActivation_licenseId_lastValidatedAt_idx" ON "LicenseActivation"("licenseId", "lastValidatedAt");

-- AddForeignKey
ALTER TABLE "License" ADD CONSTRAINT "License_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LicenseActivation" ADD CONSTRAINT "LicenseActivation_licenseId_fkey" FOREIGN KEY ("licenseId") REFERENCES "License"("id") ON DELETE CASCADE ON UPDATE CASCADE;
