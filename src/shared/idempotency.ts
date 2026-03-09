import { Request, Response, NextFunction } from 'express';
import { query } from './database.js';

export async function enforceIdempotency(req: Request, res: Response, next: NextFunction) {
  const idempotencyKey = req.headers['idempotency-key'] as string;
  if (!idempotencyKey) {
    return next();
  }

  const result = await query<{ id: string; status: string }>(
    'SELECT id, status FROM payments WHERE idempotency_key = $1',
    [idempotencyKey]
  );

  if (result.rows.length > 0) {
    const existing = result.rows[0];
    return res.status(200).json({ id: existing.id, status: existing.status });
  }

  next();
}
