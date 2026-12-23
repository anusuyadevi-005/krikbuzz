import { Router } from 'express';
import {
  getMatchBalls,
  getMatchSnapshot,
  listMatches,
  simulateMatchBall,
} from '../controllers/match.controller.js';
import {
  createPrediction,
  getMatchLeaderboard,
  getMatchPredictionWindow,
  getMyMatchPredictions,
} from '../controllers/prediction.controller.js';
import { authenticate, requireRole } from '../middleware/auth.js';

const router = Router();

// Public read endpoints (mandatory API contract)
router.get('/', listMatches);
router.get('/:id', getMatchSnapshot);
router.get('/:id/balls', getMatchBalls);
router.get('/:id/prediction-window', getMatchPredictionWindow);
router.get('/:id/leaderboard', getMatchLeaderboard);

// Authenticated fan prediction endpoints
router.post('/:id/predictions', authenticate, createPrediction);
router.get('/:id/predictions/me', authenticate, getMyMatchPredictions);

// Admin-only simulation endpoint (uses shared serialized simulator)
router.post('/:id/simulate', authenticate, requireRole('admin'), simulateMatchBall);

export default router;
