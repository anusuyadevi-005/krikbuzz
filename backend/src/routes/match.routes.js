import { Router } from 'express';
import {
  getMatchBalls,
  getMatchSnapshot,
  listMatches,
  simulateMatchBall,
} from '../controllers/match.controller.js';
import { authenticate, requireRole } from '../middleware/auth.js';

const router = Router();

// Public read endpoints (mandatory API contract)
router.get('/', listMatches);
router.get('/:id', getMatchSnapshot);
router.get('/:id/balls', getMatchBalls);

// Admin-only simulation endpoint (uses shared serialized simulator)
router.post('/:id/simulate', authenticate, requireRole('admin'), simulateMatchBall);

export default router;
