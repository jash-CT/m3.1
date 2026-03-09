import { nanoid } from 'nanoid';
import { query } from '../shared/database.js';
import { logger } from '../shared/logger.js';
import { NotFoundError, ValidationError } from '../shared/errors.js';

type PaymentStatus = 'created' | 'pending' | 'authorized' | 'captured' | 'failed' | 'refunded';

interface Payment {
  id: string;
  idempotency_key: string;
  user_id: string;
  amount: number;
  currency: string;
  payment_method_type: string;
  payment_method_id: string;
  status: PaymentStatus;
}

export async function createPayment(
  idempotencyKey: string,
  userId: string,
  amount: number,
  currency: string,
  paymentMethodType: string,
  paymentMethodId: string
): Promise<Payment> {
  if (amount <= 0) {
    throw new ValidationError('Amount must be positive');
  }

  const id = nanoid();
  await query(
    'INSERT INTO payments (id, idempotency_key, user_id, amount, currency, payment_method_type, payment_method_id, status) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
    [id, idempotencyKey, userId, amount, currency, paymentMethodType, paymentMethodId, 'created']
  );

  await logPaymentEvent(id, 'payment_created', null, 'created');

  logger.info({ paymentId: id, userId, amount, currency }, 'Payment created');
  return {
    id,
    idempotency_key: idempotencyKey,
    user_id: userId,
    amount,
    currency,
    payment_method_type: paymentMethodType,
    payment_method_id: paymentMethodId,
    status: 'created',
  };
}

export async function transitionPaymentStatus(
  paymentId: string,
  newStatus: PaymentStatus
): Promise<void> {
  const result = await query<{ status: string }>(
    'UPDATE payments SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING status',
    [newStatus, paymentId]
  );

  if (result.rows.length === 0) {
    throw new NotFoundError('Payment');
  }

  const previousStatus = result.rows[0].status;
  await logPaymentEvent(paymentId, 'status_transition', previousStatus, newStatus);

  logger.info({ paymentId, newStatus }, 'Payment status transitioned');
}

async function logPaymentEvent(
  paymentId: string,
  eventType: string,
  previousStatus: string | null,
  newStatus: string
): Promise<void> {
  await query(
    'INSERT INTO payment_events (id, payment_id, event_type, previous_status, new_status) VALUES ($1, $2, $3, $4, $5)',
    [nanoid(), paymentId, eventType, previousStatus, newStatus]
  );
}

export async function authorizePayment(paymentId: string): Promise<void> {
  await transitionPaymentStatus(paymentId, 'authorized');
  await query(
    'UPDATE payments SET authorized_at = NOW() WHERE id = $1',
    [paymentId]
  );
  logger.info({ paymentId }, 'Payment authorized');
}

export async function capturePayment(paymentId: string): Promise<void> {
  await transitionPaymentStatus(paymentId, 'captured');
  await query(
    'UPDATE payments SET captured_at = NOW() WHERE id = $1',
    [paymentId]
  );
  logger.info({ paymentId }, 'Payment captured');
}

export async function failPayment(paymentId: string, errorCode: string): Promise<void> {
  await query(
    'UPDATE payments SET status = $1, error_code = $2, updated_at = NOW() WHERE id = $3',
    ['failed', errorCode, paymentId]
  );
  await logPaymentEvent(paymentId, 'payment_failed', null, 'failed');
  logger.info({ paymentId, errorCode }, 'Payment failed');
}

export async function scheduleRetry(
  paymentId: string,
  attemptNumber: number,
  retryDelayMs: number
): Promise<void> {
  const retryAt = new Date(Date.now() + retryDelayMs);
  await query(
    'INSERT INTO payment_retries (id, payment_id, attempt_number, retry_at) VALUES ($1, $2, $3, $4)',
    [nanoid(), paymentId, attemptNumber, retryAt]
  );
  logger.info({ paymentId, attemptNumber, retryAt }, 'Payment retry scheduled');
}

export async function getPayment(paymentId: string): Promise<Payment> {
  const result = await query<Payment>(
    'SELECT id, idempotency_key, user_id, amount, currency, payment_method_type, payment_method_id, status FROM payments WHERE id = $1',
    [paymentId]
  );

  if (result.rows.length === 0) {
    throw new NotFoundError('Payment');
  }

  return result.rows[0];
}
