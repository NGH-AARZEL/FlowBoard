import "dotenv/config";

const parseBoolean = (value: string | undefined, fallback: boolean): boolean => {
  if (value === undefined) {
    return fallback;
  }

  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) {
    return true;
  }

  if (["0", "false", "no", "off"].includes(normalized)) {
    return false;
  }

  return fallback;
};

const required = [
  "DATABASE_URL",
  "API_PORT",
  "WEB_ORIGIN",
  "JWT_ACCESS_SECRET",
  "JWT_REFRESH_SECRET"
] as const;

for (const key of required) {
  if (!process.env[key]) {
    throw new Error(`Missing environment variable: ${key}`);
  }
}

const parseOrigins = (value: string): string[] =>
  value
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

const webOrigins = parseOrigins(process.env.WEB_ORIGIN as string);

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: Number(process.env.API_PORT ?? 4000),
  webOrigin: webOrigins[0] as string,
  webOrigins,
  databaseUrl: process.env.DATABASE_URL as string,
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET as string,
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET as string,
  accessTokenTtl: process.env.ACCESS_TOKEN_TTL ?? "15m",
  refreshTokenTtlDays: Number(process.env.REFRESH_TOKEN_TTL_DAYS ?? 7),
  githubClientId: process.env.GITHUB_CLIENT_ID ?? null,
  githubClientSecret: process.env.GITHUB_CLIENT_SECRET ?? null,
  githubCallbackUrl: process.env.GITHUB_CALLBACK_URL ?? null,
  githubOauthScopes: process.env.GITHUB_OAUTH_SCOPES ?? "read:user user:email repo",
  smtpHost: process.env.SMTP_HOST ?? null,
  smtpPort: Number(process.env.SMTP_PORT ?? 465),
  smtpSecure: parseBoolean(process.env.SMTP_SECURE, true),
  smtpUser: process.env.SMTP_USER ?? null,
  smtpPass: process.env.SMTP_PASS ?? null,
  smtpFromName: process.env.SMTP_FROM_NAME ?? "FlowBoard",
  smtpFromEmail: process.env.SMTP_FROM_EMAIL ?? process.env.SMTP_USER ?? null,
  emailVerificationTokenTtlHours: Number(process.env.EMAIL_VERIFICATION_TOKEN_TTL_HOURS ?? 24),
  stripeSecretKey: process.env.STRIPE_SECRET_KEY ?? null,
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? null,
  stripeProPriceId: process.env.STRIPE_PRO_PRICE_ID ?? null
};

export const isProd = env.nodeEnv === "production";
