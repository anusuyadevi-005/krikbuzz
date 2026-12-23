import { Router } from 'express';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { redisManager } from '../config/redis.js';
import { createAiControllers } from '../controllers/ai.controller.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import Ball from '../models/Ball.js';
import Match from '../models/Match.js';
import { getAdminChatStats, removeChatMessage } from '../services/chatService.js';
import { demoSimulator } from '../services/matchSimulator.js';
import { getAdminPredictionStats } from '../services/predictionService.js';
import { presenceService } from '../services/redis/presenceService.js';
import { redisPubSubService } from '../services/redis/pubSubService.js';
import { matchWsHub } from '../websocket/wsServer.js';

export function createAdminRouter(options = {}) {
  const router = Router();
  const aiControllers = createAiControllers({
    qaRateLimiter: options.qaRateLimiter,
    geminiService: options.geminiService,
  });

  /**
   * GET /api/admin/realtime-stats
   */
  router.get(
    '/realtime-stats',
    authenticate,
    requireRole('admin'),
    async (_req, res, next) => {
      try {
        const [demoMatch, totalCommittedDeliveries, cluster] = await Promise.all([
          Match.findOne({ matchId: env.DEMO_MATCH_ID }).select('lastSeq status').lean(),
          Ball.countDocuments({ matchId: env.DEMO_MATCH_ID }),
          presenceService.getClusterSummary(),
        ]);

        const wsMetrics = matchWsHub.getMetrics();

        return res.status(200).json({
          ...wsMetrics,
          totalCommittedDeliveries,
          lastCommittedSeq: demoMatch?.lastSeq ?? 0,
          simulator: demoSimulator.getStatus(),
          redis: redisManager.getHealth(),
          pubsub: redisPubSubService.getMetrics(),
          cluster,
          uptimeSeconds: Math.floor(process.uptime()),
        });
      } catch (error) {
        return next(error);
      }
    }
  );

  /**
   * GET /api/admin/prediction-stats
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

  /**
   * GET /api/admin/chat-stats
   * Real moderation, Gemini, and rate-limit operational metrics (zero secrets/PII).
   */
  router.get(
    '/chat-stats',
    authenticate,
    requireRole('admin'),
    async (_req, res, next) => {
      try {
        const stats = await getAdminChatStats({
          matchId: env.DEMO_MATCH_ID,
          rateLimiter: options.chatRateLimiter,
        });
        return res.status(200).json(stats);
      } catch (error) {
        return next(error);
      }
    }
  );

  /**
   * DELETE /api/admin/chat/:messageId
   * Soft-removes a previously approved chat message (preserving audit trail)
   * and broadcasts `{ type: 'chat_removed' }`.
   */
  router.delete(
    '/chat/:messageId',
    authenticate,
    requireRole('admin'),
    async (req, res, next) => {
      try {
        if (!mongoose.Types.ObjectId.isValid(req.params.messageId)) {
          return res.status(400).json({
            error: 'Bad Request',
            message: 'Invalid message ID format',
          });
        }
        const removed = await removeChatMessage({
          messageId: req.params.messageId,
          adminId: req.user.id,
        });
        return res.status(200).json({ message: removed });
      } catch (error) {
        return next(error);
      }
    }
  );

  /**
   * GET /api/admin/ai-stats
   * Admin-only real operational AI commentary, Q&A, summary & token metrics.
   */
  router.get('/ai-stats', authenticate, requireRole('admin'), aiControllers.getAdminAiStats);

  return router;
}

export default createAdminRouter();
