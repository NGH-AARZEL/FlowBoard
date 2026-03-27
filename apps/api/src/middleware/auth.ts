import type { NextFunction, Request, Response } from "express";
import { ApiError } from "../lib/api-error.js";
import { verifyAccessToken, authCookieNames } from "../utils/jwt.js";

export const requireAuth = (req: Request, _res: Response, next: NextFunction): void => {
  const header = req.headers.authorization;
  const bearerToken = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
  const cookieToken = req.cookies?.[authCookieNames.access] as string | undefined;
  const token = bearerToken ?? cookieToken;

  if (!token) {
    throw new ApiError(401, "Authentication required.");
  }

  try {
    const payload = verifyAccessToken(token);
    req.user = {
      id: payload.userId,
      email: payload.email,
      name: payload.name
    };
    next();
  } catch {
    throw new ApiError(401, "Invalid or expired token.");
  }
};
