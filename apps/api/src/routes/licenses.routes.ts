import { LicenseBillingCycle, LicenseProduct, LicenseStatus } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../lib/async-handler.js";
import { ApiError } from "../lib/api-error.js";
import { requireAuth } from "../middleware/auth.js";
import { prisma } from "../prisma.js";
import {
  buildLicenseKeyPreview,
  buildLicenseOverview,
  generateLicenseKey,
  getLicenseExpirationDate,
  hashLicenseKey,
  serializeManagedLicense,
  syncExpiredLicenses
} from "../services/licenses.service.js";

const licenseRouter = Router();
const licenseValidationRouter = Router();

const createLicenseSchema = z.object({
  billingCycle: z.nativeEnum(LicenseBillingCycle),
  label: z.string().trim().min(2).max(120),
  companyName: z.string().trim().max(120).optional().or(z.literal("")),
  contactEmail: z.string().trim().email().optional().or(z.literal("")),
  seats: z.coerce.number().int().min(1).max(100000).optional(),
  notes: z.string().trim().max(500).optional().or(z.literal(""))
});

const validateLicenseSchema = z.object({
  key: z.string().trim().min(12).max(120),
  instanceName: z.string().trim().min(2).max(120),
  hostname: z.string().trim().min(2).max(160),
  fingerprint: z.string().trim().min(8).max(200)
});

const requireOwnedLicense = async (licenseId: string, userId: string) => {
  const license = await prisma.license.findFirst({
    where: {
      id: licenseId,
      ownerId: userId
    },
    include: {
      activations: {
        orderBy: {
          lastValidatedAt: "desc"
        }
      }
    }
  });

  if (!license) {
    throw new ApiError(404, "Licence introuvable.");
  }

  return license;
};

licenseValidationRouter.post(
  "/licenses/validate",
  asyncHandler(async (req, res) => {
    const payload = validateLicenseSchema.parse(req.body);
    await syncExpiredLicenses();

    const license = await prisma.license.findUnique({
      where: {
        licenseKeyHash: hashLicenseKey(payload.key)
      }
    });

    if (!license || license.status !== LicenseStatus.ACTIVE || license.expiresAt <= new Date()) {
      throw new ApiError(403, "Licence invalide ou expiree.");
    }

    const now = new Date();
    await prisma.$transaction([
      prisma.license.update({
        where: { id: license.id },
        data: {
          lastValidatedAt: now
        }
      }),
      prisma.licenseActivation.upsert({
        where: {
          licenseId_fingerprint: {
            licenseId: license.id,
            fingerprint: payload.fingerprint
          }
        },
        update: {
          instanceName: payload.instanceName,
          hostname: payload.hostname,
          lastValidatedAt: now
        },
        create: {
          licenseId: license.id,
          instanceName: payload.instanceName,
          hostname: payload.hostname,
          fingerprint: payload.fingerprint,
          activatedAt: now,
          lastValidatedAt: now
        }
      })
    ]);

    res.status(200).json({
      valid: true,
      license: {
        product: license.product,
        billingCycle: license.billingCycle,
        label: license.label,
        companyName: license.companyName,
        seats: license.seats,
        keyPreview: license.keyPreview,
        expiresAt: license.expiresAt.toISOString()
      },
      entitlements: {
        githubSync: true,
        customRoles: true,
        workspaceLimit: null,
        boardStorageLimitBytes: 100 * 1024 * 1024 * 1024
      }
    });
  })
);

licenseRouter.use(requireAuth);

licenseRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    await syncExpiredLicenses();

    const licenses = await prisma.license.findMany({
      where: {
        ownerId: req.user!.id
      },
      orderBy: {
        createdAt: "desc"
      },
      include: {
        activations: {
          orderBy: {
            lastValidatedAt: "desc"
          }
        }
      }
    });

    res.status(200).json({
      licenses: licenses.map((license) => serializeManagedLicense(license)),
      overview: buildLicenseOverview(licenses)
    });
  })
);

licenseRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const payload = createLicenseSchema.parse(req.body);
    const rawKey = generateLicenseKey(LicenseProduct.TEAM_SELF_HOSTED);
    const issuedAt = new Date();

    const license = await prisma.license.create({
      data: {
        ownerId: req.user!.id,
        product: LicenseProduct.TEAM_SELF_HOSTED,
        billingCycle: payload.billingCycle,
        status: LicenseStatus.ACTIVE,
        label: payload.label,
        companyName: payload.companyName || null,
        contactEmail: payload.contactEmail || req.user!.email,
        seats: payload.seats ?? null,
        notes: payload.notes || null,
        licenseKeyHash: hashLicenseKey(rawKey),
        keyPreview: buildLicenseKeyPreview(rawKey),
        issuedAt,
        expiresAt: getLicenseExpirationDate(payload.billingCycle, issuedAt)
      },
      include: {
        activations: {
          orderBy: {
            lastValidatedAt: "desc"
          }
        }
      }
    });

    res.status(201).json({
      license: serializeManagedLicense(license),
      issuedKey: rawKey
    });
  })
);

licenseRouter.post(
  "/:licenseId/rotate",
  asyncHandler(async (req, res) => {
    const license = await requireOwnedLicense(req.params.licenseId, req.user!.id);

    if (license.status !== LicenseStatus.ACTIVE) {
      throw new ApiError(400, "Seules les licences actives peuvent etre regenerees.");
    }

    const rawKey = generateLicenseKey(license.product);
    const updatedLicense = await prisma.license.update({
      where: { id: license.id },
      data: {
        licenseKeyHash: hashLicenseKey(rawKey),
        keyPreview: buildLicenseKeyPreview(rawKey)
      },
      include: {
        activations: {
          orderBy: {
            lastValidatedAt: "desc"
          }
        }
      }
    });

    res.status(200).json({
      license: serializeManagedLicense(updatedLicense),
      issuedKey: rawKey
    });
  })
);

licenseRouter.delete(
  "/:licenseId",
  asyncHandler(async (req, res) => {
    const license = await requireOwnedLicense(req.params.licenseId, req.user!.id);

    if (license.status === LicenseStatus.REVOKED) {
      res.status(200).json({
        success: true,
        license: serializeManagedLicense(license)
      });
      return;
    }

    const revokedLicense = await prisma.license.update({
      where: { id: license.id },
      data: {
        status: LicenseStatus.REVOKED,
        revokedAt: new Date()
      },
      include: {
        activations: {
          orderBy: {
            lastValidatedAt: "desc"
          }
        }
      }
    });

    res.status(200).json({
      success: true,
      license: serializeManagedLicense(revokedLicense)
    });
  })
);

export { licenseRouter, licenseValidationRouter };
