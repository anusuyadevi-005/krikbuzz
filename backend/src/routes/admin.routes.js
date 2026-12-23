import { Router } from 'express';
import { env } from '../config/env.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import Ball from '../models/Ball.js';
import Match from '../models/Match.js';
import { demoSimulator } from '../services/matchSimulator.js';
import { getAdminPredictionStats } from '../services/predictionService.js';
import { matchWsHub } from '../websocket/wsServer.js';

const router = Router();

/**
 * GET /api/admin/realtime-stats
 * Admin-only operational metrics for WebSocket broadcasting & simulator health.
 * Exposes zero tokens, PII, or fabricated metrics.
 */
router.get(
  '/realtime-stats',
  authenticate,
  requireRole('admin'),
  async (_req, res, next) => {
    try {
      const [demoMatch, totalCommittedDeliveries] = await Promise.all([
        Match.findOne({ matchId: env.DEMO_MATCH_ID }).select('lastSeq status').lean(),
        Ball.countDocuments({ matchId: env.DEMO_MATCH_ID }),
      ]);

      const wsMetrics = matchWsHub.getMetrics();

      return res.status(200).json({
        ...wsMetrics,
        totalCommittedDeliveries,
        lastCommittedSeq: demoMatch?.lastSeq ?? 0,
        simulator: demoSimulator.getStatus(),
        uptimeSeconds: Math.floor(process.uptime()),
      });
    } catch (error) {
      return next(error);
    }
  }
);

/**
 * GET /api/admin/prediction-stats
 * Admin-only operational prediction & settlement metrics.
 * Never exposes PII or allows modifying fan points.
 */
router.get(
  '/prediction-stats',
  authenticate,
  requireRole('admin'),
  async (_req, res, next) => {
    try {
      const stats = await getAdminPredictionStats(env.DEMO_MATCH_ID);
      return res.status(200).json(stats);
    } catch (error) {
      return next(error);
    }
  }
);

export default router;
