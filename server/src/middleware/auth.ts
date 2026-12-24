import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { UserRole, type UserRoleType } from "../models/User.js";

export interface AuthenticatedUser {
  userId: string;
  role: UserRoleType;
  shopId?: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

const validRoles = new Set<string>(Object.values(UserRole));

export function authenticateJwt(
  request: AuthenticatedRequest,
  response: Response,
  next: NextFunction
): void {
  const authHeader = request.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    response.status(401).json({ error: "Authentication required" });
    return;
  }

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    response.status(401).json({ error: "Authentication required" });
    return;
  }

  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    next(new Error("JWT_SECRET is not configured"));
    return;
  }

  try {
    const decoded = jwt.verify(token, jwtSecret);
    if (
      typeof decoded !== "object" ||
      decoded === null ||
      typeof decoded.userId !== "string" ||
      typeof decoded.role !== "string" ||
      !validRoles.has(decoded.role)
    ) {
      response.status(401).json({ error: "Invalid token" });
      return;
    }

    const shopId =
      typeof decoded.shopId === "string" && decoded.shopId.length > 0
        ? decoded.shopId
        : undefined;

    request.user = {
      userId: decoded.userId,
      role: decoded.role as UserRoleType,
      ...(shopId ? { shopId } : {}),
    };

    next();
  } catch (error) {
    if (
      error instanceof jwt.TokenExpiredError ||
      error instanceof jwt.JsonWebTokenError ||
      error instanceof jwt.NotBeforeError
    ) {
      response.status(401).json({ error: "Invalid or expired token" });
      return;
    }

    next(error);
  }
}

export function requireRole(...allowedRoles: UserRoleType[]) {
  return (
    request: AuthenticatedRequest,
    response: Response,
    next: NextFunction
  ): void => {
    if (!request.user) {
      response.status(401).json({ error: "Authentication required" });
      return;
    }

    if (!allowedRoles.includes(request.user.role)) {
      response.status(403).json({ error: "Insufficient permissions" });
      return;
    }

    next();
  };
}
