import { nanoid } from 'nanoid';
import { query } from '../shared/database.js';
import { logger } from '../shared/logger.js';

interface FraudAssessment {
  id: string;
  paymentId: string;
  riskScore: number;
  action: 'block' | 'flag' | 'allow';
  rulesMatched: string[];
}

interface FraudRuleRow {
  id: string;
  name: string;
  rule_type: string;
  conditions: unknown;
  risk_score: number;
  action: 'block' | 'flag' | 'allow';
}

function evaluateRule(rule: FraudRuleRow, _metadata: unknown): boolean {
  // Integration point: evaluate rule.conditions against metadata (velocity, amount, geo, device).
  return false;
}

export async function assessPayment(paymentId: string, metadata: unknown): Promise<FraudAssessment> {
  const rules = await query<FraudRuleRow>(
    'SELECT id, name, rule_type, conditions, risk_score, action FROM fraud_rules WHERE enabled = true'
  );

  let totalRiskScore = 0;
  const matchedRules: string[] = [];
  let finalAction: 'block' | 'flag' | 'allow' = 'allow';

  for (const rule of rules.rows) {
    const matched = evaluateRule(rule, metadata);
    if (matched) {
      matchedRules.push(rule.id);
      totalRiskScore += rule.risk_score;
      if (rule.action === 'block') {
        finalAction = 'block';
      } else if (rule.action === 'flag' && finalAction !== 'block') {
        finalAction = 'flag';
      }
    }
  }

  if (totalRiskScore > 80 && finalAction === 'allow') {
    finalAction = 'flag';
  }

  const assessmentId = nanoid();
  await query(
    'INSERT INTO fraud_assessments (id, payment_id, risk_score, action, rules_matched) VALUES ($1, $2, $3, $4, $5)',
    [assessmentId, paymentId, totalRiskScore, finalAction, JSON.stringify(matchedRules)]
  );

  if (finalAction === 'flag') {
    await createFraudCase(paymentId);
  }

  logger.info({ paymentId, riskScore: totalRiskScore, action: finalAction }, 'Fraud assessment completed');
  return { id: assessmentId, paymentId, riskScore: totalRiskScore, action: finalAction, rulesMatched: matchedRules };
}

export async function createFraudCase(paymentId: string): Promise<string> {
  const caseId = nanoid();
  await query(
    'INSERT INTO fraud_cases (id, payment_id, status) VALUES ($1, $2, $3)',
    [caseId, paymentId, 'open']
  );
  logger.info({ caseId, paymentId }, 'Fraud case created');
  return caseId;
}

export async function updateFraudCase(
  caseId: string,
  status: 'investigating' | 'resolved_fraud' | 'resolved_legitimate',
  assignedTo?: string,
  resolutionNotes?: string
): Promise<void> {
  await query(
    'UPDATE fraud_cases SET status = $1, assigned_to = $2, resolution_notes = $3, resolved_at = NOW() WHERE id = $4',
    [status, assignedTo || null, resolutionNotes || null, caseId]
  );
  logger.info({ caseId, status }, 'Fraud case updated');
}
