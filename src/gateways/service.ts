import { nanoid } from 'nanoid';
import crypto from 'crypto';
import { query } from '../shared/database.js';
import { logger } from '../shared/logger.js';
import { AppError } from '../shared/errors.js';

interface CircuitBreakerState {
  state: 'closed' | 'open' | 'half_open';
  failureCount: number;
  lastFailureAt?: Date;
  openedAt?: Date;
}

interface PartnerConfigRow {
  partner_name: string;
  base_url: string;
  adapter_type: string;
  circuit_breaker_threshold: number;
  circuit_breaker_timeout_seconds: number;
  enabled: boolean;
}

const circuitBreakers = new Map<string, CircuitBreakerState>();

export async function executePartnerRequest(
  partnerId: string,
  method: string,
  path: string,
  body?: unknown
): Promise<unknown> {
  const partnerConfig = await query<PartnerConfigRow>(
    'SELECT partner_name, base_url, adapter_type, circuit_breaker_threshold, circuit_breaker_timeout_seconds, enabled FROM partner_configs WHERE partner_id = $1',
    [partnerId]
  );

  if (partnerConfig.rows.length === 0 || !partnerConfig.rows[0].enabled) {
    throw new AppError(503, 'PARTNER_UNAVAILABLE', 'Partner not available');
  }

  const partnerCfg = partnerConfig.rows[0];
  const breaker = await getCircuitBreakerState(partnerId);

  if (breaker.state === 'open') {
    const timeoutMs = partnerCfg.circuit_breaker_timeout_seconds * 1000;
    if (breaker.openedAt && Date.now() - breaker.openedAt.getTime() < timeoutMs) {
      throw new AppError(503, 'CIRCUIT_BREAKER_OPEN', 'Partner circuit breaker is open');
    } else {
      breaker.state = 'half_open';
      circuitBreakers.set(partnerId, breaker);
    }
  }

  const requestId = nanoid();
  const startTime = Date.now();

  try {
    // Adapter would call partnerCfg.base_url + path here. Placeholder response.
    const response = { status: 200, data: {} as unknown };

    const duration = Date.now() - startTime;
    await query(
      'INSERT INTO partner_requests (id, partner_id, method, path, request_body, response_status, response_body, duration_ms) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
      [requestId, partnerId, method, path, body ? JSON.stringify(body) : null, response.status, JSON.stringify(response.data), duration]
    );

    if (breaker.state === 'half_open') {
      breaker.state = 'closed';
      breaker.failureCount = 0;
      circuitBreakers.set(partnerId, breaker);
      await updateCircuitBreakerState(partnerId, breaker);
    }

    logger.info({ partnerId, requestId, method, path, duration }, 'Partner request succeeded');
    return response.data;
  } catch (err) {
    const duration = Date.now() - startTime;
    await query(
      'INSERT INTO partner_requests (id, partner_id, method, path, request_body, response_status, duration_ms) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [requestId, partnerId, method, path, body ? JSON.stringify(body) : null, 500, duration]
    );

    breaker.failureCount++;
    breaker.lastFailureAt = new Date();

    if (breaker.failureCount >= partnerCfg.circuit_breaker_threshold) {
      breaker.state = 'open';
      breaker.openedAt = new Date();
    }

    circuitBreakers.set(partnerId, breaker);
    await updateCircuitBreakerState(partnerId, breaker);

    logger.error({ err, partnerId, requestId, method, path }, 'Partner request failed');
    throw new AppError(503, 'PARTNER_REQUEST_FAILED', 'Partner request failed');
  }
}

async function getCircuitBreakerState(partnerId: string): Promise<CircuitBreakerState> {
  if (circuitBreakers.has(partnerId)) {
    return circuitBreakers.get(partnerId)!;
  }

  const result = await query<{ state: string; failure_count: number; last_failure_at: Date | null; opened_at: Date | null }>(
    'SELECT state, failure_count, last_failure_at, opened_at FROM circuit_breaker_state WHERE partner_id = $1',
    [partnerId]
  );

  if (result.rows.length > 0) {
    const row = result.rows[0];
    const state: CircuitBreakerState = {
      state: row.state as CircuitBreakerState['state'],
      failureCount: row.failure_count,
      lastFailureAt: row.last_failure_at ?? undefined,
      openedAt: row.opened_at ?? undefined,
    };
    circuitBreakers.set(partnerId, state);
    return state;
  }

  const newState: CircuitBreakerState = { state: 'closed', failureCount: 0 };
  circuitBreakers.set(partnerId, newState);
  await query(
    'INSERT INTO circuit_breaker_state (partner_id, state, failure_count) VALUES ($1, $2, $3)',
    [partnerId, 'closed', 0]
  );
  return newState;
}

async function updateCircuitBreakerState(partnerId: string, state: CircuitBreakerState): Promise<void> {
  await query(
    'UPDATE circuit_breaker_state SET state = $1, failure_count = $2, last_failure_at = $3, opened_at = $4, updated_at = NOW() WHERE partner_id = $5',
    [state.state, state.failureCount, state.lastFailureAt ?? null, state.openedAt ?? null, partnerId]
  );
}

export function generateWebhookSignature(payload: unknown, secret: Buffer): string {
  const payloadString = JSON.stringify(payload);
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(payloadString);
  return hmac.digest('hex');
}

export function verifyWebhookSignature(payload: unknown, signature: string, secret: Buffer): boolean {
  const expectedSignature = generateWebhookSignature(payload, secret);
  const expectedBuffer = Buffer.from(expectedSignature, 'utf-8');
  const providedBuffer = Buffer.from(signature, 'utf-8');

  if (expectedBuffer.length !== providedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuffer, providedBuffer);
}
