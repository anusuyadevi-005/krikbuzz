import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';

const router = Router();

/**
 * Phase 2 protected authorization boundary for future match simulation.
 * - Unauthenticated -> HTTP 401
 * - Authenticated fan -> HTTP 403
 * - Authenticated admin -> HTTP 501 (simulation arrives in Phase 3)
 */
router.post('/:id/simulate', authenticate, requireRole('admin'), (_req, res) => {
  return res.status(501).json({
    error: 'Not Implemented',
    message: 'Match simulation will be implemented in Phase 3.',
  });
});

export default router;
