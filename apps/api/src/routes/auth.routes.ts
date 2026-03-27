import crypto from "node:crypto";
import { Router } from "express";
import { SubscriptionPlan, SubscriptionStatus, ThemePreference } from "@prisma/client";
import { z } from "zod";
import jwt from "jsonwebtoken";
import { prisma } from "../prisma.js";
import { asyncHandler } from "../lib/async-handler.js";
import { ApiError } from "../lib/api-error.js";
import { hashPassword, verifyPassword } from "../utils/password.js";
import { hashToken } from "../utils/token-hash.js";
import {
  authCookieNames,
  clearAuthCookies,
  setAuthCookies,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken
} from "../utils/jwt.js";
import { requireAuth } from "../middleware/auth.js";
import { env } from "../config/env.js";
import { sendEmailVerificationMail } from "../services/mail.service.js";
import {
  getGithubAuthorizeUrl,
  getGithubProfileFromCode,
  upsertUserFromGithub
} from "../services/github.service.js";
import { buildSubscriptionSnapshot } from "../services/subscription.service.js";
import { ensureDefaultWorkspaceForUser } from "../services/workspace.service.js";

const authRouter = Router();
const GITHUB_STATE_COOKIE = "github_oauth_state";

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8)
});

const registerSchema = credentialsSchema.extend({
  name: z.string().min(2).max(80)
});

const verifyEmailSchema = z.object({
  token: z.string().min(32)
});

const resendVerificationSchema = z.object({
  email: z.string().email()
});

const updateProfileSchema = z
  .object({
    name: z.string().min(2).max(80).optional(),
    avatarUrl: z.union([z.string().url(), z.literal(""), z.null()]).optional(),
    themePreference: z.nativeEnum(ThemePreference).optional()
  })
  .refine(
    (value) =>
      value.name !== undefined ||
      value.avatarUrl !== undefined ||
      value.themePreference !== undefined,
    {
      message: "Nothing to update."
    }
  );

const buildAuthResponse = (user: {
  id: string;
  name: string;
  email: string;
  emailVerifiedAt?: Date | null;
  githubUsername?: string | null;
  avatarUrl?: string | null;
  themePreference: ThemePreference;
  subscriptionPlan: SubscriptionPlan;
  subscriptionStatus: SubscriptionStatus;
  subscriptionCurrentPeriodEnd: Date | null;
  subscriptionCancelAtPeriodEnd: boolean;
}) => ({
  user: {
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerifiedAt: user.emailVerifiedAt ?? null,
    githubUsername: user.githubUsername ?? null,
    avatarUrl: user.avatarUrl ?? null,
    themePreference: user.themePreference,
    subscription: buildSubscriptionSnapshot(user)
  }
});

const issueSessionTokens = async (
  user: { id: string; name: string; email: string },
  sessionId?: string
) => {
  const expiresAt = new Date(Date.now() + env.refreshTokenTtlDays * 24 * 60 * 60 * 1000);

  const session =
    sessionId === undefined
      ? await prisma.session.create({
          data: {
            userId: user.id,
            refreshTokenHash: "pending",
            expiresAt
          }
        })
      : await prisma.session.update({
          where: { id: sessionId },
          data: {
            expiresAt,
            revokedAt: null
          }
        });

  const accessToken = signAccessToken({
    userId: user.id,
    email: user.email,
    name: user.name
  });

  const refreshToken = signRefreshToken({
    userId: user.id,
    sessionId: session.id
  });

  await prisma.session.update({
    where: { id: session.id },
    data: {
      refreshTokenHash: hashToken(refreshToken),
      expiresAt
    }
  });

  return { accessToken, refreshToken };
};

const issueEmailVerificationToken = async (user: {
  id: string;
  name: string;
  email: string;
}) => {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + env.emailVerificationTokenTtlHours * 60 * 60 * 1000);

  await prisma.$transaction([
    prisma.emailVerificationToken.updateMany({
      where: {
        userId: user.id,
        consumedAt: null
      },
      data: {
        consumedAt: new Date()
      }
    }),
    prisma.emailVerificationToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt
      }
    })
  ]);

  const verifyUrl = `${env.webOrigin}/verify-email?token=${encodeURIComponent(rawToken)}`;
  const sent = await sendEmailVerificationMail({
    email: user.email,
    name: user.name,
    verifyUrl
  });

  if (!sent) {
    throw new ApiError(500, "Email service is not configured on server.");
  }
};

const signGithubState = (redirectTo: string): string => {
  return jwt.sign({ redirectTo }, env.jwtAccessSecret, { expiresIn: "10m" });
};

const verifyGithubState = (state: string): { redirectTo: string } => {
  return jwt.verify(state, env.jwtAccessSecret) as { redirectTo: string };
};

authRouter.get(
  "/github/start",
  asyncHandler(async (req, res) => {
    const redirectTo = typeof req.query.redirectTo === "string" ? req.query.redirectTo : "/boards";
    const state = signGithubState(redirectTo);

    res.cookie(GITHUB_STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: "lax",
      secure: env.nodeEnv === "production",
      maxAge: 10 * 60 * 1000,
      path: "/"
    });

    const authorizeUrl = getGithubAuthorizeUrl(state);
    res.redirect(authorizeUrl);
  })
);

authRouter.get(
  "/github/callback",
  asyncHandler(async (req, res) => {
    const code = typeof req.query.code === "string" ? req.query.code : null;
    const state = typeof req.query.state === "string" ? req.query.state : null;
    const cookieState = req.cookies?.[GITHUB_STATE_COOKIE] as string | undefined;

    if (!code || !state || !cookieState || state !== cookieState) {
      throw new ApiError(400, "Invalid GitHub OAuth state.");
    }

    let redirectTo = "/boards";
    try {
      const decoded = verifyGithubState(state);
      if (decoded.redirectTo.startsWith("/")) {
        redirectTo = decoded.redirectTo;
      }
    } catch {
      throw new ApiError(400, "Expired GitHub OAuth state.");
    } finally {
      res.clearCookie(GITHUB_STATE_COOKIE, { path: "/" });
    }

    const profile = await getGithubProfileFromCode(code);
    const user = await upsertUserFromGithub(profile);
    await ensureDefaultWorkspaceForUser(user);
    const tokens = await issueSessionTokens(user);
    setAuthCookies(res, tokens.accessToken, tokens.refreshToken);

    res.redirect(`${env.webOrigin}${redirectTo}`);
  })
);

authRouter.post(
  "/register",
  asyncHandler(async (req, res) => {
    const payload = registerSchema.parse(req.body);

    const existingUser = await prisma.user.findUnique({
      where: { email: payload.email.toLowerCase() }
    });

    if (existingUser) {
      throw new ApiError(409, "Email already in use.");
    }

    const user = await prisma.user.create({
      data: {
        name: payload.name,
        email: payload.email.toLowerCase(),
        passwordHash: await hashPassword(payload.password),
        emailVerifiedAt: null
      }
    });

    await ensureDefaultWorkspaceForUser(user);
    await issueEmailVerificationToken(user);

    res.status(201).json({
      message: "Account created. Please verify your email before logging in."
    });
  })
);

authRouter.post(
  "/login",
  asyncHandler(async (req, res) => {
    const payload = credentialsSchema.parse(req.body);
    const user = await prisma.user.findUnique({
      where: { email: payload.email.toLowerCase() }
    });

    if (!user || !(await verifyPassword(payload.password, user.passwordHash))) {
      throw new ApiError(401, "Invalid credentials.");
    }

    if (!user.emailVerifiedAt) {
      throw new ApiError(403, "Email not verified. Check your inbox or request a new verification email.");
    }

    const tokens = await issueSessionTokens(user);
    setAuthCookies(res, tokens.accessToken, tokens.refreshToken);

    res.status(200).json(buildAuthResponse(user));
  })
);

authRouter.post(
  "/verify-email",
  asyncHandler(async (req, res) => {
    const payload = verifyEmailSchema.parse(req.body);
    const tokenHash = hashToken(payload.token);

    const record = await prisma.emailVerificationToken.findUnique({
      where: { tokenHash },
      include: { user: true }
    });

    if (!record || record.consumedAt || record.expiresAt < new Date()) {
      throw new ApiError(400, "Invalid or expired verification token.");
    }

    const [user] = await prisma.$transaction([
      prisma.user.update({
        where: { id: record.userId },
        data: {
          emailVerifiedAt: new Date()
        }
      }),
      prisma.emailVerificationToken.update({
        where: { id: record.id },
        data: {
          consumedAt: new Date()
        }
      })
    ]);

    const tokens = await issueSessionTokens(user);
    setAuthCookies(res, tokens.accessToken, tokens.refreshToken);
    res.status(200).json(buildAuthResponse(user));
  })
);

authRouter.post(
  "/resend-verification",
  asyncHandler(async (req, res) => {
    const payload = resendVerificationSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { email: payload.email.toLowerCase() },
      select: {
        id: true,
        name: true,
        email: true,
        emailVerifiedAt: true
      }
    });

    if (user && !user.emailVerifiedAt) {
      await issueEmailVerificationToken(user);
    }

    res.status(200).json({
      message: "If the account exists and is not verified, a verification email has been sent."
    });
  })
);

authRouter.post(
  "/refresh",
  asyncHandler(async (req, res) => {
    const refreshToken = req.cookies?.[authCookieNames.refresh] as string | undefined;

    if (!refreshToken) {
      throw new ApiError(401, "Refresh token missing.");
    }

    let payload: { userId: string; sessionId: string };
    try {
      payload = verifyRefreshToken(refreshToken);
    } catch {
      throw new ApiError(401, "Invalid refresh token.");
    }

    const session = await prisma.session.findUnique({
      where: { id: payload.sessionId },
      include: { user: true }
    });

    if (!session || session.userId !== payload.userId || session.revokedAt !== null || session.expiresAt < new Date()) {
      throw new ApiError(401, "Session expired.");
    }

    if (session.refreshTokenHash !== hashToken(refreshToken)) {
      throw new ApiError(401, "Refresh token mismatch.");
    }

    const tokens = await issueSessionTokens(session.user, session.id);
    setAuthCookies(res, tokens.accessToken, tokens.refreshToken);

    res.status(200).json(buildAuthResponse(session.user));
  })
);

authRouter.post(
  "/logout",
  asyncHandler(async (req, res) => {
    const refreshToken = req.cookies?.[authCookieNames.refresh] as string | undefined;

    if (refreshToken) {
      try {
        const payload = verifyRefreshToken(refreshToken);
        await prisma.session.updateMany({
          where: {
            id: payload.sessionId,
            userId: payload.userId,
            revokedAt: null
          },
          data: {
            revokedAt: new Date()
          }
        });
      } catch {
        // Ignore malformed tokens during logout.
      }
    }

    clearAuthCookies(res);
    res.status(204).send();
  })
);

authRouter.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        name: true,
        email: true,
        emailVerifiedAt: true,
        githubUsername: true,
        avatarUrl: true,
        themePreference: true,
        subscriptionPlan: true,
        subscriptionStatus: true,
        subscriptionCurrentPeriodEnd: true,
        subscriptionCancelAtPeriodEnd: true
      }
    });

    if (!user) {
      throw new ApiError(404, "User not found.");
    }

    res.status(200).json(buildAuthResponse(user));
  })
);

authRouter.patch(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const payload = updateProfileSchema.parse(req.body);

    const updatedUser = await prisma.user.update({
      where: { id: req.user!.id },
      data: {
        ...(payload.name !== undefined ? { name: payload.name.trim() } : {}),
        ...(payload.avatarUrl !== undefined
          ? {
              avatarUrl: payload.avatarUrl === "" ? null : payload.avatarUrl
            }
          : {}),
        ...(payload.themePreference !== undefined
          ? {
              themePreference: payload.themePreference
            }
          : {})
      },
      select: {
        id: true,
        name: true,
        email: true,
        emailVerifiedAt: true,
        githubUsername: true,
        avatarUrl: true,
        themePreference: true,
        subscriptionPlan: true,
        subscriptionStatus: true,
        subscriptionCurrentPeriodEnd: true,
        subscriptionCancelAtPeriodEnd: true
      }
    });

    const refreshToken = req.cookies?.[authCookieNames.refresh] as string | undefined;
    if (refreshToken) {
      try {
        const refreshPayload = verifyRefreshToken(refreshToken);
        const tokens = await issueSessionTokens(updatedUser, refreshPayload.sessionId);
        setAuthCookies(res, tokens.accessToken, tokens.refreshToken);
      } catch {
        // Ignore refresh rotation failure here; profile update still succeeds.
      }
    }

    res.status(200).json(buildAuthResponse(updatedUser));
  })
);

export { authRouter };
