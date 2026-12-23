import { Router } from 'express';
import { createAiControllers } from '../controllers/ai.controller.js';
import { createChatControllers } from '../controllers/chat.controller.js';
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

export function createMatchRouter(options = {}) {
  const router = Router();
  const chatControllers = createChatControllers({
    rateLimiter: options.chatRateLimiter,
    moderator: options.moderator,
  });
  const aiControllers = createAiControllers({
    qaRateLimiter: options.qaRateLimiter,
    geminiService: options.geminiService,
  });

  // Public read endpoints (mandatory API contract)
  router.get('/', listMatches);
  router.get('/:id', getMatchSnapshot);
  router.get('/:id/balls', getMatchBalls);
  router.get('/:id/prediction-window', getMatchPredictionWindow);
  router.get('/:id/leaderboard', getMatchLeaderboard);
  router.get('/:id/chat', chatControllers.getMatchChatHistory);
  router.get('/:id/summary', aiControllers.getMatchSummaries);

  // Authenticated fan prediction, chat & AI Q&A endpoints
  router.post('/:id/predictions', authenticate, createPrediction);
  router.get('/:id/predictions/me', authenticate, getMyMatchPredictions);
  router.post('/:id/chat', authenticate, chatControllers.postChatMessage);
  router.post('/:id/ask', authenticate, aiControllers.askMatch);

  // Admin-only simulation endpoint (uses shared serialized simulator)
  router.post('/:id/simulate', authenticate, requireRole('admin'), simulateMatchBall);

  return router;
}

export default createMatchRouter();
