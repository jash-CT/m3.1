import crypto from 'crypto';

interface Config {
  nodeEnv: string;
  port: number;
  databaseUrl: string;
  aws: {
    region: string;
    accessKeyId: string;
    secretAccessKey: string;
    s3BucketName: string;
  };
  auth: {
    secretKey: Buffer;
  };
  webhook: {
    signingSecret: Buffer;
  };
  allowedOrigins: string[];
  partnerApiKeys: Map<string, Buffer>;
  mlFraudEndpoint: string;
}

function constantTimeCompare(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function validateSecret(name: string, value: string | undefined, minLength: number): Buffer {
  if (!value || value.trim().length === 0) {
    throw new Error(`FATAL: ${name} is missing or empty`);
  }
  if (value.includes('PLACEHOLDER')) {
    throw new Error(`FATAL: ${name} contains placeholder value - must be replaced with real secret`);
  }
  if (value.length < minLength) {
    throw new Error(`FATAL: ${name} must be at least ${minLength} characters`);
  }
  return Buffer.from(value, 'utf-8');
}

function validateRequired(name: string, value: string | undefined): string {
  if (!value || value.trim().length === 0) {
    throw new Error(`FATAL: ${name} is required but not set`);
  }
  return value;
}

function loadConfig(): Config {
  const authSecret = validateSecret('AUTH_SECRET_KEY', process.env.AUTH_SECRET_KEY, 32);
  const webhookSecret = validateSecret('WEBHOOK_SIGNING_SECRET', process.env.WEBHOOK_SIGNING_SECRET, 32);

  const awsAccessKey = validateSecret('AWS_ACCESS_KEY_ID', process.env.AWS_ACCESS_KEY_ID, 16);
  const awsSecretKey = validateSecret('AWS_SECRET_ACCESS_KEY', process.env.AWS_SECRET_ACCESS_KEY, 32);

  const originsRaw = validateRequired('ALLOWED_ORIGINS', process.env.ALLOWED_ORIGINS);
  const origins = originsRaw.split(',').map(o => o.trim()).filter(o => o.length > 0);
  if (origins.length === 0 || origins.some(o => o === '*')) {
    throw new Error('FATAL: ALLOWED_ORIGINS must be explicit list, no wildcards');
  }

  const partnerKeysRaw = validateRequired('PARTNER_API_KEYS', process.env.PARTNER_API_KEYS);
  const partnerApiKeys = new Map<string, Buffer>();
  partnerKeysRaw.split(',').forEach(pair => {
    const [partnerId, key] = pair.split(':');
    if (!partnerId || !key || key.length < 32) {
      throw new Error(`FATAL: Invalid partner API key format for ${partnerId}`);
    }
    partnerApiKeys.set(partnerId.trim(), Buffer.from(key.trim(), 'utf-8'));
  });

  return {
    nodeEnv: process.env.NODE_ENV || 'production',
    port: parseInt(process.env.PORT || '3000', 10),
    databaseUrl: validateRequired('DATABASE_URL', process.env.DATABASE_URL),
    aws: {
      region: validateRequired('AWS_REGION', process.env.AWS_REGION),
      accessKeyId: awsAccessKey.toString('utf-8'),
      secretAccessKey: awsSecretKey.toString('utf-8'),
      s3BucketName: validateRequired('S3_BUCKET_NAME', process.env.S3_BUCKET_NAME),
    },
    auth: {
      secretKey: authSecret,
    },
    webhook: {
      signingSecret: webhookSecret,
    },
    allowedOrigins: origins,
    partnerApiKeys,
    mlFraudEndpoint: validateRequired('ML_FRAUD_ENDPOINT', process.env.ML_FRAUD_ENDPOINT),
  };
}

export const config = loadConfig();
export { constantTimeCompare };
