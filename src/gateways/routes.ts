import { Router } from 'express';
import { body, param } from 'express-validator';
import { validateRequest, authenticatePartner } from '../shared/middleware.js';
import * as gatewayService from './service.js';
import { config } from '../shared/config.js';
import { logger } from '../shared/logger.js';

const router = Router();

router.post(
  '/partners/:partnerId/execute',
  authenticatePartner,
  param('partnerId').isString().notEmpty(),
  body('method').isIn(['GET', 'POST', 'PUT', 'DELETE']),
  body('path').isString().notEmpty(),
  body('body').optional().isObject(),
  validateRequest,
  async (req, res, next) => {
    try {
      const result = await gatewayService.executePartnerRequest(
        req.params.partnerId,
        req.body.method,
        req.body.path,
        req.body.body
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/webhooks/receive',
  body('signature').isString().notEmpty(),
  body('payload').isObject(),
  validateRequest,
  async (req, res, next) => {
    try {
      const isValid = gatewayService.verifyWebhookSignature(
        req.body.payload,
        req.body.signature,
        config.webhook.signingSecret
      );

      if (!isValid) {
        logger.warn({ signature: req.body.signature }, 'Invalid webhook signature');
        return res.status(401).json({ error: 'Invalid signature' });
      }

      logger.info({ payload: req.body.payload }, 'Webhook received');
      res.status(200).json({ message: 'Webhook processed' });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
