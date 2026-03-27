import crypto from "node:crypto";
import { LicenseBillingCycle, LicenseProduct, LicenseStatus } from "@prisma/client";
import { prisma } from "../prisma.js";

const monthlyLicenseDurationDays = 31;
const yearlyLicenseDurationDays = 366;

export const syncExpiredLicenses = async (): Promise<void> => {
  await prisma.license.updateMany({
    where: {
      status: LicenseStatus.ACTIVE,
      expiresAt: {
        lt: new Date()
      }
    },
    data: {
      status: LicenseStatus.EXPIRED
    }
  });
};

export const hashLicenseKey = (licenseKey: string): string => {
  return crypto.createHash("sha256").update(licenseKey).digest("hex");
};

export const generateLicenseKey = (product: LicenseProduct = LicenseProduct.TEAM_SELF_HOSTED): string => {
  const productPrefix = product === LicenseProduct.TEAM_SELF_HOSTED ? "FBTEAM" : "FBLIC";
  const chunks = Array.from({ length: 4 }, () => crypto.randomBytes(3).toString("hex").toUpperCase());
  return `${productPrefix}-${chunks.join("-")}`;
};

export const buildLicenseKeyPreview = (licenseKey: string): string => {
  const compact = licenseKey.replace(/[^A-Z0-9]/gi, "");
  return `${licenseKey.slice(0, 8)}••••${compact.slice(-6)}`;
};

export const getLicenseExpirationDate = (
  billingCycle: LicenseBillingCycle,
  issuedAt = new Date()
): Date => {
  const expiresAt = new Date(issuedAt);
  expiresAt.setDate(
    expiresAt.getDate() +
      (billingCycle === LicenseBillingCycle.YEARLY
        ? yearlyLicenseDurationDays
        : monthlyLicenseDurationDays)
  );
  return expiresAt;
};

export const serializeLicenseActivation = (activation: {
  id: string;
  licenseId: string;
  instanceName: string;
  hostname: string;
  fingerprint: string;
  activatedAt: Date;
  lastValidatedAt: Date;
  createdAt: Date;
}) => ({
  id: activation.id,
  licenseId: activation.licenseId,
  instanceName: activation.instanceName,
  hostname: activation.hostname,
  fingerprint: activation.fingerprint,
  activatedAt: activation.activatedAt.toISOString(),
  lastValidatedAt: activation.lastValidatedAt.toISOString(),
  createdAt: activation.createdAt.toISOString()
});

export const serializeManagedLicense = (license: {
  id: string;
  ownerId: string;
  product: LicenseProduct;
  billingCycle: LicenseBillingCycle;
  status: LicenseStatus;
  label: string;
  companyName: string | null;
  contactEmail: string | null;
  seats: number | null;
  notes: string | null;
  keyPreview: string;
  issuedAt: Date;
  expiresAt: Date;
  lastValidatedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  activations: Array<{
    id: string;
    licenseId: string;
    instanceName: string;
    hostname: string;
    fingerprint: string;
    activatedAt: Date;
    lastValidatedAt: Date;
    createdAt: Date;
  }>;
}) => ({
  id: license.id,
  ownerId: license.ownerId,
  product: license.product,
  billingCycle: license.billingCycle,
  status: license.status,
  label: license.label,
  companyName: license.companyName,
  contactEmail: license.contactEmail,
  seats: license.seats,
  notes: license.notes,
  keyPreview: license.keyPreview,
  issuedAt: license.issuedAt.toISOString(),
  expiresAt: license.expiresAt.toISOString(),
  lastValidatedAt: license.lastValidatedAt?.toISOString() ?? null,
  revokedAt: license.revokedAt?.toISOString() ?? null,
  createdAt: license.createdAt.toISOString(),
  updatedAt: license.updatedAt.toISOString(),
  activations: license.activations.map((activation) => serializeLicenseActivation(activation))
});

export const buildLicenseOverview = (
  licenses: Array<{
    status: LicenseStatus;
    activations: Array<{ id: string }>;
  }>
) => {
  const activeLicenses = licenses.filter((license) => license.status === LicenseStatus.ACTIVE).length;
  const expiredLicenses = licenses.filter((license) => license.status === LicenseStatus.EXPIRED).length;
  const revokedLicenses = licenses.filter((license) => license.status === LicenseStatus.REVOKED).length;
  const activationCount = licenses.reduce(
    (total, license) => total + license.activations.length,
    0
  );

  return {
    totalLicenses: licenses.length,
    activeLicenses,
    expiredLicenses,
    revokedLicenses,
    activationCount
  };
};
