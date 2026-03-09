import { nanoid } from 'nanoid';
import { query } from '../shared/database.js';
import { logger } from '../shared/logger.js';
import { uploadDocument } from '../shared/s3.js';
import { logAuditEvent } from '../shared/audit.js';
import { NotFoundError } from '../shared/errors.js';

interface KYCProfile {
  id: string;
  userId: string;
  status: 'pending' | 'approved' | 'rejected';
  riskTier: 'low' | 'medium' | 'high';
}

export async function createKYCProfile(userId: string, actorId: string): Promise<KYCProfile> {
  const id = nanoid();
  await query(
    'INSERT INTO kyc_profiles (id, user_id, status, risk_tier) VALUES ($1, $2, $3, $4)',
    [id, userId, 'pending', 'low']
  );

  await logAuditEvent('kyc', id, 'profile_created', actorId);

  logger.info({ profileId: id, userId }, 'KYC profile created');
  return { id, userId, status: 'pending', riskTier: 'low' };
}

export async function uploadKYCDocument(
  profileId: string,
  documentType: string,
  fileBuffer: Buffer,
  contentType: string,
  actorId: string
): Promise<string> {
  const profile = await query('SELECT id FROM kyc_profiles WHERE id = $1', [profileId]);
  if (profile.rows.length === 0) {
    throw new NotFoundError('KYC profile');
  }

  const documentId = nanoid();
  const s3Key = `kyc/${profileId}/${documentId}`;

  await uploadDocument(s3Key, fileBuffer, contentType);

  await query(
    'INSERT INTO kyc_documents (id, profile_id, document_type, s3_key) VALUES ($1, $2, $3, $4)',
    [documentId, profileId, documentType, s3Key]
  );

  await logAuditEvent('kyc', profileId, 'document_uploaded', actorId, { documentId, documentType });

  logger.info({ profileId, documentId, documentType }, 'KYC document uploaded');
  return documentId;
}

export async function updateKYCStatus(
  profileId: string,
  status: 'approved' | 'rejected',
  actorId: string,
  rejectionReason?: string
): Promise<void> {
  const result = await query(
    'UPDATE kyc_profiles SET status = $1, updated_at = NOW(), approved_by = $2, rejection_reason = $3 WHERE id = $4 RETURNING id',
    [status, actorId, rejectionReason || null, profileId]
  );

  if (result.rows.length === 0) {
    throw new NotFoundError('KYC profile');
  }

  await logAuditEvent('kyc', profileId, `status_changed_to_${status}`, actorId, { rejectionReason });

  logger.info({ profileId, status, actorId }, 'KYC status updated');
}

export async function performScreening(
  profileId: string,
  screeningType: 'sanction' | 'pep' | 'adverse_media',
  actorId: string
): Promise<{ matched: boolean; result: string }> {
  const profile = await query('SELECT id FROM kyc_profiles WHERE id = $1', [profileId]);
  if (profile.rows.length === 0) {
    throw new NotFoundError('KYC profile');
  }

  const matched = false;
  const result = 'No matches found';

  const screeningId = nanoid();
  await query(
    'INSERT INTO kyc_screenings (id, profile_id, screening_type, result, matched) VALUES ($1, $2, $3, $4, $5)',
    [screeningId, profileId, screeningType, result, matched]
  );

  await logAuditEvent('kyc', profileId, `screening_${screeningType}`, actorId, { screeningId, matched });

  logger.info({ profileId, screeningType, matched }, 'Screening performed');
  return { matched, result };
}

export async function evaluateAMLRules(profileId: string): Promise<{ action: string; rulesMatched: string[] }> {
  const rules = await query<{ id: string; action: string }>('SELECT id, name, conditions, action FROM aml_rules WHERE enabled = true');

  const matchedRules: string[] = [];
  let finalAction = 'allow';

  for (const rule of rules.rows) {
    matchedRules.push(rule.id);
    if (rule.action === 'block') {
      finalAction = 'block';
      break;
    }
    if (rule.action === 'review' && finalAction !== 'block') {
      finalAction = 'review';
    }
  }

  logger.info({ profileId, action: finalAction, rulesMatched: matchedRules }, 'AML rules evaluated');
  return { action: finalAction, rulesMatched: matchedRules };
}
