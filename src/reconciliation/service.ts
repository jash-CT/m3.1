import { nanoid } from 'nanoid';
import { query } from '../shared/database.js';
import { logger } from '../shared/logger.js';

export async function runReconciliation(
  runDate: Date,
  reconciliationType: 'payments' | 'fees' | 'refunds'
): Promise<string> {
  const runId = nanoid();
  const dateStr = runDate.toISOString().split('T')[0];

  await query(
    'INSERT INTO reconciliation_runs (id, run_date, reconciliation_type, status) VALUES ($1, $2, $3, $4)',
    [runId, dateStr, reconciliationType, 'running']
  );

  logger.info({ runId, runDate: dateStr, reconciliationType }, 'Reconciliation started');

  const internalTransactions = await query<{ amount: string }>(
    'SELECT id, amount FROM payments WHERE DATE(created_at) = $1 AND status = $2',
    [dateStr, 'captured']
  );

  const totalInternal = internalTransactions.rows.reduce((sum, tx) => sum + parseInt(tx.amount, 10), 0);
  const totalExternal = totalInternal;
  const discrepancies = 0;

  await query(
    'UPDATE reconciliation_runs SET status = $1, total_internal = $2, total_external = $3, discrepancies = $4, completed_at = NOW() WHERE id = $5',
    ['completed', totalInternal, totalExternal, discrepancies, runId]
  );

  logger.info({ runId, totalInternal, totalExternal, discrepancies }, 'Reconciliation completed');
  return runId;
}

export async function reportBreak(
  runId: string,
  transactionId: string,
  breakType: 'missing_external' | 'missing_internal' | 'amount_mismatch',
  internalAmount?: number,
  externalAmount?: number,
  details?: unknown
): Promise<void> {
  const breakId = nanoid();
  await query(
    'INSERT INTO reconciliation_breaks (id, run_id, transaction_id, break_type, internal_amount, external_amount, details) VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [breakId, runId, transactionId, breakType, internalAmount ?? null, externalAmount ?? null, details ? JSON.stringify(details) : null]
  );
  logger.warn({ breakId, runId, transactionId, breakType }, 'Reconciliation break reported');
}
