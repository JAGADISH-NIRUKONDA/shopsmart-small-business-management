import type { NextFunction, Request, RequestHandler, Response } from "express";

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  message?: string;
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

export function createRateLimiter(
  options: RateLimiterOptions
): RequestHandler {
  const {
    windowMs,
    maxRequests,
    message = "Too many requests, please try again later",
  } = options;

  const store = new Map<string, RateLimitEntry>();

  return (request: Request, response: Response, next: NextFunction): void => {
    let key = "unknown-client";
    try {
      key =
        request.ip || request.socket?.remoteAddress || "unknown-client";
    } catch {
      key = request.socket?.remoteAddress || "unknown-client";
    }
    const now = Date.now();
    const existing = store.get(key);

    if (!existing || existing.resetAt <= now) {
      store.set(key, {
        count: 1,
        resetAt: now + windowMs,
      });
      next();
      return;
    }

    if (existing.count >= maxRequests) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((existing.resetAt - now) / 1000)
      );
      response.setHeader("Retry-After", String(retryAfterSeconds));
      response.status(429).json({ error: message });
      return;
    }

    existing.count += 1;
    next();
  };
}

export const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  message: "Too many authentication attempts, please try again later",
});
