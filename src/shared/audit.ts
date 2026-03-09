import { query } from './database.js';
import { logger } from './logger.js';
import { nanoid } from 'nanoid';

export async function logAuditEvent(
  domain: string,
  entityId: string,
  action: string,
  actorId: string,
  metadata?: unknown
): Promise<void> {
  try {
    if (domain === 'kyc') {
      await query(
        'INSERT INTO kyc_audit_logs (id, profile_id, action, actor_id, metadata) VALUES ($1, $2, $3, $4, $5)',
        [nanoid(), entityId, action, actorId, metadata ? JSON.stringify(metadata) : null]
      );
    }
    logger.info({ domain, entityId, action, actorId }, 'Audit log created');
  } catch (err) {
    logger.error({ err, domain, entityId, action }, 'Failed to create audit log');
  }
}
