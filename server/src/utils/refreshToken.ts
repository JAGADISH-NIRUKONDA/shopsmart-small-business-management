import crypto from "node:crypto";

const DEFAULT_REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function generateRefreshToken(): string {
  return crypto.randomBytes(48).toString("hex");
}

export function hashRefreshToken(token: string): string {
  const refreshSecret = process.env.JWT_REFRESH_SECRET?.trim();
  if (refreshSecret) {
    return crypto
      .createHmac("sha256", refreshSecret)
      .update(token)
      .digest("hex");
  }

  return crypto.createHash("sha256").update(token).digest("hex");
}

export function getRefreshTokenExpiresAt(): Date {
  const days = Number(process.env.JWT_REFRESH_EXPIRES_DAYS);
  const ttlMs =
    Number.isFinite(days) && days > 0
      ? days * 24 * 60 * 60 * 1000
      : DEFAULT_REFRESH_TTL_MS;

  return new Date(Date.now() + ttlMs);
}
