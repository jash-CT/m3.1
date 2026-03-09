import { Request, Response, NextFunction } from 'express';
import { validationResult } from 'express-validator';
import { config, constantTimeCompare } from './config.js';
import { logger } from './logger.js';
import { AppError, UnauthorizedError, ValidationError, RateLimitError } from './errors.js';
import { enforceIdempotency as enforceIdempotencyMiddleware } from './idempotency.js';

export { enforceIdempotencyMiddleware as enforceIdempotency };

export function validateRequest(req: Request, res: Response, next: NextFunction) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }
  next();
}

const rateLimiters = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_WINDOW = 60000;
const RATE_LIMIT_MAX = 100;
const CLEANUP_INTERVAL = 300000;

setInterval(() => {
  const now = Date.now();
  for (const [key, limiter] of rateLimiters.entries()) {
    if (limiter.resetAt < now) {
      rateLimiters.delete(key);
    }
  }
}, CLEANUP_INTERVAL);

export function rateLimitMiddleware(req: Request, res: Response, next: NextFunction) {
  const identifier = req.ip || 'unknown';
  const now = Date.now();

  let limiter = rateLimiters.get(identifier);
  if (!limiter || limiter.resetAt < now) {
    limiter = { count: 0, resetAt: now + RATE_LIMIT_WINDOW };
    rateLimiters.set(identifier, limiter);
  }

  limiter.count++;

  if (limiter.count > RATE_LIMIT_MAX) {
    throw new RateLimitError();
  }

  next();
}

export function authenticate(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new UnauthorizedError('Missing or invalid authorization header');
  }

  const token = authHeader.substring(7);
  const tokenBuffer = Buffer.from(token, 'utf-8');

  if (!constantTimeCompare(tokenBuffer, config.auth.secretKey)) {
    throw new UnauthorizedError('Invalid credentials');
  }

  next();
}

export function authenticatePartner(req: Request, res: Response, next: NextFunction) {
  const apiKey = req.headers['x-api-key'] as string;
  if (!apiKey) {
    throw new UnauthorizedError('Missing API key');
  }

  const partnerId = req.headers['x-partner-id'] as string;
  if (!partnerId) {
    throw new UnauthorizedError('Missing partner ID');
  }

  const expectedKey = config.partnerApiKeys.get(partnerId);
  if (!expectedKey) {
    throw new UnauthorizedError('Unknown partner');
  }

  const providedKey = Buffer.from(apiKey, 'utf-8');
  if (!constantTimeCompare(providedKey, expectedKey)) {
    throw new UnauthorizedError('Invalid API key');
  }

  (req as Request & { partnerId: string }).partnerId = partnerId;
  next();
}

export function errorHandler(err: Error, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    logger.warn({ err, path: req.path, method: req.method }, 'Application error');
    return res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
      },
    });
  }

  logger.error({ err, path: req.path, method: req.method }, 'Unhandled error');
  return res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
    },
  });
}

export function corsMiddleware(req: Request, res: Response, next: NextFunction) {
  const origin = req.headers.origin;

  if (req.method === 'OPTIONS') {
    if (!req.headers.authorization && !req.headers['x-api-key']) {
      throw new UnauthorizedError('Preflight requires auth headers');
    }
  }

  if (origin && config.allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-API-Key,X-Partner-Id');
    res.setHeader('Access-Control-Max-Age', '86400');
  }

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  next();
}

export function enforceContentType(req: Request, res: Response, next: NextFunction) {
  if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
    const contentType = req.headers['content-type'];
    if (!contentType || !contentType.includes('application/json')) {
      throw new ValidationError('Content-Type must be application/json');
    }
  }
  next();
}
