import { nanoid } from 'nanoid';
import crypto from 'crypto';
import { query } from '../shared/database.js';
import { logger } from '../shared/logger.js';
import { NotFoundError, ValidationError } from '../shared/errors.js';
import { config } from '../shared/config.js';

type CardStatus = 'ordered' | 'active' | 'blocked' | 'expired';

interface Card {
  id: string;
  userId: string;
  lastFour: string;
  status: CardStatus;
}

function getEncryptionKey(): Buffer {
  const key = config.auth.secretKey;
  if (key.length >= 32) return key.subarray(0, 32);
  return crypto.createHash('sha256').update(key).digest();
}

function encryptCardData(data: string): string {
  const iv = crypto.randomBytes(16);
  const key = getEncryptionKey();
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
  let encrypted = cipher.update(data, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  return iv.toString('hex') + ':' + encrypted;
}

export async function createCard(
  userId: string,
  cardNumber: string,
  expiryMonth: number,
  expiryYear: number,
  cvv: string
): Promise<Card> {
  if (cardNumber.length < 13 || cardNumber.length > 19) {
    throw new ValidationError('Invalid card number');
  }
  if (expiryMonth < 1 || expiryMonth > 12) {
    throw new ValidationError('Invalid expiry month');
  }

  const id = nanoid();
  const lastFour = cardNumber.slice(-4);
  const cardNumberEncrypted = encryptCardData(cardNumber);
  const cvvEncrypted = encryptCardData(cvv);

  await query(
    'INSERT INTO cards (id, user_id, card_number_encrypted, last_four, expiry_month, expiry_year, cvv_encrypted, status) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
    [id, userId, cardNumberEncrypted, lastFour, expiryMonth, expiryYear, cvvEncrypted, 'ordered']
  );

  logger.info({ cardId: id, userId, lastFour }, 'Card created');
  return { id, userId, lastFour, status: 'ordered' };
}

export async function updateCardStatus(cardId: string, status: CardStatus): Promise<void> {
  const result = await query(
    'UPDATE cards SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING id',
    [status, cardId]
  );

  if (result.rows.length === 0) {
    throw new NotFoundError('Card');
  }

  logger.info({ cardId, status }, 'Card status updated');
}

export async function setCardControl(
  cardId: string,
  controlType: 'mcc_block' | 'geo_block' | 'online_block',
  value: string
): Promise<void> {
  const card = await query('SELECT id FROM cards WHERE id = $1', [cardId]);
  if (card.rows.length === 0) {
    throw new NotFoundError('Card');
  }

  await query(
    'INSERT INTO card_controls (id, card_id, control_type, value) VALUES ($1, $2, $3, $4)',
    [nanoid(), cardId, controlType, value]
  );

  logger.info({ cardId, controlType, value }, 'Card control set');
}

export async function setCardPIN(cardId: string, pin: string): Promise<void> {
  if (pin.length !== 4 || !/^\d{4}$/.test(pin)) {
    throw new ValidationError('PIN must be 4 digits');
  }

  const card = await query('SELECT id FROM cards WHERE id = $1', [cardId]);
  if (card.rows.length === 0) {
    throw new NotFoundError('Card');
  }

  const pinHash = crypto.createHash('sha256').update(pin).digest('hex');

  await query(
    'INSERT INTO card_pins (card_id, pin_hash) VALUES ($1, $2) ON CONFLICT (card_id) DO UPDATE SET pin_hash = $2, attempts = 0, locked = false, updated_at = NOW()',
    [cardId, pinHash]
  );

  logger.info({ cardId }, 'Card PIN set');
}

export async function createCardToken(
  cardId: string,
  walletType: 'apple_pay' | 'google_pay' | 'samsung_pay',
  tokenReference: string
): Promise<string> {
  const card = await query('SELECT id FROM cards WHERE id = $1', [cardId]);
  if (card.rows.length === 0) {
    throw new NotFoundError('Card');
  }

  const tokenId = nanoid();
  await query(
    'INSERT INTO card_tokens (id, card_id, wallet_type, token_reference, status) VALUES ($1, $2, $3, $4, $5)',
    [tokenId, cardId, walletType, tokenReference, 'active']
  );

  logger.info({ cardId, tokenId, walletType }, 'Card token created');
  return tokenId;
}
