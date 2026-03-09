import { Router } from 'express';
import { body, param } from 'express-validator';
import { validateRequest, authenticate } from '../shared/middleware.js';
import * as fraudService from './service.js';

const router = Router();

router.post(
  '/assess',
  authenticate,
  body('paymentId').isString().notEmpty(),
  body('metadata').isObject(),
  validateRequest,
  async (req, res, next) => {
    try {
      const assessment = await fraudService.assessPayment(req.body.paymentId, req.body.metadata);
      res.status(200).json(assessment);
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/cases/:caseId',
  authenticate,
  param('caseId').isString().notEmpty(),
  body('status').isIn(['investigating', 'resolved_fraud', 'resolved_legitimate']),
  body('assignedTo').optional().isString(),
  body('resolutionNotes').optional().isString(),
  validateRequest,
  async (req, res, next) => {
    try {
      await fraudService.updateFraudCase(
        req.params.caseId,
        req.body.status,
        req.body.assignedTo,
        req.body.resolutionNotes
      );
      res.status(200).json({ message: 'Case updated' });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
