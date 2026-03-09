import { Router } from 'express';
import { body, param } from 'express-validator';
import { validateRequest, authenticate } from '../shared/middleware.js';
import * as kycService from './service.js';

const router = Router();

router.post(
  '/profiles',
  authenticate,
  body('userId').isString().notEmpty(),
  validateRequest,
  async (req, res, next) => {
    try {
      const profile = await kycService.createKYCProfile(req.body.userId, 'system');
      res.status(201).json(profile);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/profiles/:profileId/documents',
  authenticate,
  param('profileId').isString().notEmpty(),
  body('documentType').isString().notEmpty(),
  validateRequest,
  async (req, res, next) => {
    try {
      const fileBuffer = Buffer.from(req.body.fileData, 'base64');
      const documentId = await kycService.uploadKYCDocument(
        req.params.profileId,
        req.body.documentType,
        fileBuffer,
        req.body.contentType || 'application/octet-stream',
        'system'
      );
      res.status(201).json({ documentId });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/profiles/:profileId/status',
  authenticate,
  param('profileId').isString().notEmpty(),
  body('status').isIn(['approved', 'rejected']),
  body('rejectionReason').optional().isString(),
  validateRequest,
  async (req, res, next) => {
    try {
      await kycService.updateKYCStatus(
        req.params.profileId,
        req.body.status,
        'system',
        req.body.rejectionReason
      );
      res.status(200).json({ message: 'Status updated' });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/profiles/:profileId/screenings',
  authenticate,
  param('profileId').isString().notEmpty(),
  body('screeningType').isIn(['sanction', 'pep', 'adverse_media']),
  validateRequest,
  async (req, res, next) => {
    try {
      const result = await kycService.performScreening(
        req.params.profileId,
        req.body.screeningType,
        'system'
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/profiles/:profileId/aml-evaluation',
  authenticate,
  param('profileId').isString().notEmpty(),
  validateRequest,
  async (req, res, next) => {
    try {
      const result = await kycService.evaluateAMLRules(req.params.profileId);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
