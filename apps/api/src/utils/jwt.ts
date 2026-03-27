import jwt from "jsonwebtoken";
import ms, { type StringValue } from "ms";
import type { Response } from "express";
import { env, isProd } from "../config/env.js";

const ACCESS_COOKIE = "access_token";
const REFRESH_COOKIE = "refresh_token";

interface AccessPayload {
  userId: string;
  email: string;
  name: string;
}

interface RefreshPayload {
  userId: string;
  sessionId: string;
}

export const signAccessToken = (payload: AccessPayload): string => {
  return jwt.sign(payload, env.jwtAccessSecret, {
    expiresIn: env.accessTokenTtl as jwt.SignOptions["expiresIn"]
  });
};

export const signRefreshToken = (payload: RefreshPayload): string => {
  return jwt.sign(payload, env.jwtRefreshSecret, {
    expiresIn: `${env.refreshTokenTtlDays}d` as jwt.SignOptions["expiresIn"]
  });
};

export const verifyAccessToken = (token: string): AccessPayload => {
  return jwt.verify(token, env.jwtAccessSecret) as AccessPayload;
};

export const verifyRefreshToken = (token: string): RefreshPayload => {
  return jwt.verify(token, env.jwtRefreshSecret) as RefreshPayload;
};

export const setAuthCookies = (res: Response, accessToken: string, refreshToken: string): void => {
  const parsedAccessTtl = ms(env.accessTokenTtl as StringValue);
  const accessMaxAge = Number.isFinite(parsedAccessTtl) ? parsedAccessTtl : 15 * 60 * 1000;

  res.cookie(ACCESS_COOKIE, accessToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    maxAge: accessMaxAge,
    path: "/"
  });

  res.cookie(REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    maxAge: env.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
    path: "/"
  });
};

export const clearAuthCookies = (res: Response): void => {
  res.clearCookie(ACCESS_COOKIE, { path: "/" });
  res.clearCookie(REFRESH_COOKIE, { path: "/" });
};

export const authCookieNames = {
  access: ACCESS_COOKIE,
  refresh: REFRESH_COOKIE
};
