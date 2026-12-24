import jwt, { type SignOptions } from "jsonwebtoken";
import type { UserRoleType } from "../models/User.js";

export interface AccessTokenPayload {
  userId: string;
  role: UserRoleType;
  shopId?: string;
}

export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) {
    throw new Error("JWT_SECRET is not configured");
  }
  return secret;
}

export function getAccessTokenExpiry(): SignOptions["expiresIn"] {
  const configured = process.env.JWT_ACCESS_EXPIRES_IN?.trim();
  return (configured || "15m") as SignOptions["expiresIn"];
}

export function signAccessToken(payload: AccessTokenPayload): string {
  const claims: AccessTokenPayload = {
    userId: payload.userId,
    role: payload.role,
    ...(payload.shopId ? { shopId: payload.shopId } : {}),
  };

  return jwt.sign(claims, getJwtSecret(), {
    expiresIn: getAccessTokenExpiry(),
  });
}
