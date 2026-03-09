import { Router } from 'express';
import { body, param } from 'express-validator';
import { validateRequest, authenticate } from '../shared/middleware.js';
import * as cardService from './service.js';

const router = Router();

router.post(
  '/',
  authenticate,
  body('userId').isString().notEmpty(),
  body('cardNumber').isString().notEmpty(),
  body('expiryMonth').isInt({ min: 1, max: 12 }),
  body('expiryYear').isInt({ min: 2024 }),
  body('cvv').isString().isLength({ min: 3, max: 4 }),
  validateRequest,
  async (req, res, next) => {
    try {
      const card = await cardService.createCard(
        req.body.userId,
        req.body.cardNumber,
        req.body.expiryMonth,
        req.body.expiryYear,
        req.body.cvv
      );
      res.status(201).json(card);
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/:cardId/status',
  authenticate,
  param('cardId').isString().notEmpty(),
  body('status').isIn(['ordered', 'active', 'blocked', 'expired']),
  validateRequest,
  async (req, res, next) => {
    try {
      await cardService.updateCardStatus(req.params.cardId, req.body.status);
      res.status(200).json({ message: 'Card status updated' });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:cardId/controls',
  authenticate,
  param('cardId').isString().notEmpty(),
  body('controlType').isIn(['mcc_block', 'geo_block', 'online_block']),
  body('value').isString().notEmpty(),
  validateRequest,
  async (req, res, next) => {
    try {
      await cardService.setCardControl(req.params.cardId, req.body.controlType, req.body.value);
      res.status(201).json({ message: 'Card control set' });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:cardId/pin',
  authenticate,
  param('cardId').isString().notEmpty(),
  body('pin').isString().isLength({ min: 4, max: 4 }),
  validateRequest,
  async (req, res, next) => {
    try {
      await cardService.setCardPIN(req.params.cardId, req.body.pin);
      res.status(200).json({ message: 'PIN set' });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:cardId/tokens',
  authenticate,
  param('cardId').isString().notEmpty(),
  body('walletType').isIn(['apple_pay', 'google_pay', 'samsung_pay']),
  body('tokenReference').isString().notEmpty(),
  validateRequest,
  async (req, res, next) => {
    try {
      const tokenId = await cardService.createCardToken(
        req.params.cardId,
        req.body.walletType,
        req.body.tokenReference
      );
      res.status(201).json({ tokenId });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
