import { runReconciliation } from './service.js';
import { logger } from '../shared/logger.js';

async function main() {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);

  try {
    await runReconciliation(yesterday, 'payments');
    logger.info('Daily reconciliation batch completed');
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'Reconciliation batch failed');
    process.exit(1);
  }
}

main();
