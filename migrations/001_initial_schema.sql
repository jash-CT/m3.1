-- KYC/AML Tables
CREATE TABLE kyc_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  risk_tier TEXT NOT NULL CHECK (risk_tier IN ('low', 'medium', 'high')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  approved_by TEXT,
  rejection_reason TEXT
);

CREATE TABLE kyc_documents (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES kyc_profiles(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL,
  s3_key TEXT NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verified BOOLEAN DEFAULT FALSE
);

CREATE TABLE kyc_screenings (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES kyc_profiles(id) ON DELETE CASCADE,
  screening_type TEXT NOT NULL CHECK (screening_type IN ('sanction', 'pep', 'adverse_media')),
  result TEXT NOT NULL,
  matched BOOLEAN NOT NULL,
  screened_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE aml_rules (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  rule_type TEXT NOT NULL,
  conditions JSONB NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('flag', 'block', 'review')),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE kyc_audit_logs (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_kyc_audit_profile ON kyc_audit_logs(profile_id, created_at DESC);

-- Payment Tables
CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  amount BIGINT NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL,
  payment_method_type TEXT NOT NULL CHECK (payment_method_type IN ('card', 'bank_transfer', 'wallet')),
  payment_method_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('created', 'pending', 'authorized', 'captured', 'failed', 'refunded')),
  error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  authorized_at TIMESTAMPTZ,
  captured_at TIMESTAMPTZ,
  metadata JSONB
);

CREATE INDEX idx_payments_user ON payments(user_id, created_at DESC);
CREATE INDEX idx_payments_status ON payments(status, created_at DESC);

CREATE TABLE payment_events (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  previous_status TEXT,
  new_status TEXT,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_payment_events ON payment_events(payment_id, created_at DESC);

CREATE TABLE payment_retries (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  attempt_number INT NOT NULL,
  retry_at TIMESTAMPTZ NOT NULL,
  executed BOOLEAN NOT NULL DEFAULT FALSE,
  result TEXT
);

CREATE TABLE webhooks (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL,
  url TEXT NOT NULL,
  payload JSONB NOT NULL,
  signature TEXT NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 5,
  next_attempt_at TIMESTAMPTZ NOT NULL,
  delivered BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_webhooks_pending ON webhooks(next_attempt_at) WHERE NOT delivered;

-- Card Issuing Tables
CREATE TABLE cards (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  card_number_encrypted TEXT NOT NULL,
  last_four TEXT NOT NULL,
  expiry_month INT NOT NULL CHECK (expiry_month BETWEEN 1 AND 12),
  expiry_year INT NOT NULL,
  cvv_encrypted TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ordered', 'active', 'blocked', 'expired')),
  spend_limit_daily BIGINT,
  spend_limit_monthly BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_cards_user ON cards(user_id);

CREATE TABLE card_controls (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  control_type TEXT NOT NULL CHECK (control_type IN ('mcc_block', 'geo_block', 'online_block')),
  value TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE card_pins (
  card_id TEXT PRIMARY KEY REFERENCES cards(id) ON DELETE CASCADE,
  pin_hash TEXT NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  locked BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE card_tokens (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  wallet_type TEXT NOT NULL CHECK (wallet_type IN ('apple_pay', 'google_pay', 'samsung_pay')),
  token_reference TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('active', 'suspended', 'deleted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Fraud Detection Tables
CREATE TABLE fraud_rules (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  rule_type TEXT NOT NULL CHECK (rule_type IN ('velocity', 'amount', 'geo', 'device')),
  conditions JSONB NOT NULL,
  risk_score INT NOT NULL CHECK (risk_score BETWEEN 0 AND 100),
  action TEXT NOT NULL CHECK (action IN ('block', 'flag', 'allow')),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE fraud_assessments (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL,
  risk_score INT NOT NULL CHECK (risk_score BETWEEN 0 AND 100),
  action TEXT NOT NULL CHECK (action IN ('block', 'flag', 'allow')),
  rules_matched JSONB NOT NULL,
  ml_score NUMERIC,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_fraud_assessments_payment ON fraud_assessments(payment_id);

CREATE TABLE fraud_cases (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'investigating', 'resolved_fraud', 'resolved_legitimate')),
  assigned_to TEXT,
  resolution_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

-- Reconciliation Tables
CREATE TABLE reconciliation_runs (
  id TEXT PRIMARY KEY,
  run_date DATE NOT NULL,
  reconciliation_type TEXT NOT NULL CHECK (reconciliation_type IN ('payments', 'fees', 'refunds')),
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
  total_internal BIGINT,
  total_external BIGINT,
  discrepancies INT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  UNIQUE(run_date, reconciliation_type)
);

CREATE TABLE reconciliation_breaks (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES reconciliation_runs(id) ON DELETE CASCADE,
  transaction_id TEXT NOT NULL,
  break_type TEXT NOT NULL CHECK (break_type IN ('missing_external', 'missing_internal', 'amount_mismatch')),
  internal_amount BIGINT,
  external_amount BIGINT,
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Partner Gateway Tables
CREATE TABLE partner_configs (
  partner_id TEXT PRIMARY KEY,
  partner_name TEXT NOT NULL,
  api_key_hash TEXT NOT NULL,
  base_url TEXT NOT NULL,
  adapter_type TEXT NOT NULL,
  rate_limit_per_minute INT NOT NULL DEFAULT 60,
  circuit_breaker_threshold INT NOT NULL DEFAULT 5,
  circuit_breaker_timeout_seconds INT NOT NULL DEFAULT 60,
  webhook_url TEXT,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE partner_requests (
  id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  request_body JSONB,
  response_status INT,
  response_body JSONB,
  duration_ms INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_partner_requests ON partner_requests(partner_id, created_at DESC);

CREATE TABLE circuit_breaker_state (
  partner_id TEXT PRIMARY KEY,
  state TEXT NOT NULL CHECK (state IN ('closed', 'open', 'half_open')),
  failure_count INT NOT NULL DEFAULT 0,
  last_failure_at TIMESTAMPTZ,
  opened_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
