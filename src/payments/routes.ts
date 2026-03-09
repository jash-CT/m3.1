import { Router } from 'express';
import { body, param } from 'express-validator';
import { nanoid } from 'nanoid';
import { validateRequest, authenticate, enforceIdempotency } from '../shared/middleware.js';
import * as paymentService from './service.js';

const router = Router();

router.post(
  '/',
  authenticate,
  enforceIdempotency,
  body('userId').isString().notEmpty(),
  body('amount').isInt({ min: 1 }),
  body('currency').isString().isLength({ min: 3, max: 3 }),
  body('paymentMethodType').isIn(['card', 'bank_transfer', 'wallet']),
  body('paymentMethodId').isString().notEmpty(),
  validateRequest,
  async (req, res, next) => {
    try {
      const idempotencyKey = (req.headers['idempotency-key'] as string) || nanoid();
      const payment = await paymentService.createPayment(
        idempotencyKey,
        req.body.userId,
        req.body.amount,
        req.body.currency,
        req.body.paymentMethodType,
        req.body.paymentMethodId
      );
      res.status(201).json(payment);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:paymentId/authorize',
  authenticate,
  param('paymentId').isString().notEmpty(),
  validateRequest,
  async (req, res, next) => {
    try {
      await paymentService.authorizePayment(req.params.paymentId);
      res.status(200).json({ message: 'Payment authorized' });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:paymentId/capture',
  authenticate,
  param('paymentId').isString().notEmpty(),
  validateRequest,
  async (req, res, next) => {
    try {
      await paymentService.capturePayment(req.params.paymentId);
      res.status(200).json({ message: 'Payment captured' });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/:paymentId',
  authenticate,
  param('paymentId').isString().notEmpty(),
  validateRequest,
  async (req, res, next) => {
    try {
      const payment = await paymentService.getPayment(req.params.paymentId);
      res.status(200).json(payment);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
