import express from 'express';
import helmet from 'helmet';
import { config } from './shared/config.js';
import { logger } from './shared/logger.js';
import { pool } from './shared/database.js';
import {
  errorHandler,
  rateLimitMiddleware,
  corsMiddleware,
  enforceContentType,
} from './shared/middleware.js';

import kycRoutes from './kyc/routes.js';
import paymentRoutes from './payments/routes.js';
import cardRoutes from './cards/routes.js';
import fraudRoutes from './fraud/routes.js';
import gatewayRoutes from './gateways/routes.js';

const app = express();

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
    },
  },
  hsts: {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true,
  },
}));

app.use(express.json({ limit: '1mb' }));
app.use(corsMiddleware);
app.use(rateLimitMiddleware);
app.use(enforceContentType);

app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'healthy', timestamp: new Date().toISOString() });
});

app.use('/api/kyc', kycRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/cards', cardRoutes);
app.use('/api/fraud', fraudRoutes);
app.use('/api/gateways', gatewayRoutes);

app.use(errorHandler);

const server = app.listen(config.port, '0.0.0.0', () => {
  logger.info({ port: config.port, env: config.nodeEnv }, 'Server started');
});

process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down gracefully');
  server.close(async () => {
    await pool.end();
    logger.info('Server shut down');
    process.exit(0);
  });
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error({ reason, promise }, 'Unhandled rejection');
  process.exit(1);
});

process.on('uncaughtException', (err) => {
  logger.error({ err }, 'Uncaught exception');
  process.exit(1);
});
