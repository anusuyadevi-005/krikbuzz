import { env } from '../config/env.js';
import { SlidingWindowRateLimiter } from '../middleware/chatRateLimiter.js';
import { RedisRateLimiter } from '../services/redis/rateLimiter.js';
import Ball from '../models/Ball.js';
import InningsSummary from '../models/InningsSummary.js';
import Match from '../models/Match.js';
import {
  answerMatchQuestion,
  getQaMetrics,
} from '../services/ai/questionAnswerService.js';
import { geminiService as defaultGeminiService } from '../services/geminiService.js';
import { askQuestionSchema, formatZodErrors } from '../utils/validators.js';

export const defaultQaRateLimiter = new RedisRateLimiter({
  prefix: 'qa',
  maxAttempts: env.AI_QA_RATE_LIMIT,
  windowMs: env.AI_QA_RATE_WINDOW_MS,
  fallback: new SlidingWindowRateLimiter({
    maxAttempts: env.AI_QA_RATE_LIMIT,
    windowMs: env.AI_QA_RATE_WINDOW_MS,
  }),
});

function parseOptionalPositiveInt(raw) {
  if (raw === undefined || raw === '') return null;
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return Number.NaN;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : Number.NaN;
}

export function createAiControllers(options = {}) {
  const qaRateLimiter = options.qaRateLimiter || defaultQaRateLimiter;
  const geminiService = options.geminiService || defaultGeminiService;

  /**
   * POST /api/matches/:id/ask
   * Authenticated grounded Ask the Match assistant (mandatory top-level `answer`).
   */
  async function askMatch(req, res, next) {
    try {
      const parsed = askQuestionSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Validation Error',
          message: 'Invalid question payload',
          details: formatZodErrors(parsed.error),
        });
      }

      const matchExists = await Match.exists({ matchId: req.params.id });
      if (!matchExists) {
        return res.status(404).json({
          error: 'Not Found',
          message: `Match "${req.params.id}" not found`,
        });
      }

      const limit = await qaRateLimiter.consume(req.user.id);
      if (!limit.allowed) {
        res.set('Retry-After', String(limit.retryAfterSeconds));
        return res.status(429).json({
          error: 'RATE_LIMIT_EXCEEDED',
          message: 'AI Q&A rate limit exceeded. Please wait before asking again.',
          retryAfterMs: limit.retryAfterMs,
        });
      }

      const result = await answerMatchQuestion({
        matchId: req.params.id,
        question: parsed.data.question,
        geminiService,
      });

      return res.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  }

  /**
   * GET /api/matches/:id/summary
   * Public endpoint returning stored innings summaries (optional ?matchCycle=&innings=).
   */
  async function getMatchSummaries(req, res, next) {
    try {
      const matchId = req.params.id;
      const matchExists = await Match.exists({ matchId });
      if (!matchExists) {
        return res.status(404).json({
          error: 'Not Found',
          message: `Match "${matchId}" not found`,
        });
      }

      const matchCycle = parseOptionalPositiveInt(req.query.matchCycle);
      const innings = parseOptionalPositiveInt(req.query.innings);

      if (Number.isNaN(matchCycle) || Number.isNaN(innings) || (innings !== null && innings > 2)) {
        return res.status(400).json({
          error: 'Bad Request',
          message: 'Invalid summary query parameters.',
        });
      }

      const query = { matchId };
      if (matchCycle !== null) query.matchCycle = matchCycle;
      if (innings !== null) query.innings = innings;

      const docs = await InningsSummary.find(query)
        .sort({ matchCycle: -1, innings: -1 })
        .limit(10)
        .lean();

      return res.status(200).json({
        matchId,
        summaries: docs.map((d) => ({
          matchId: d.matchId,
          matchCycle: d.matchCycle,
          innings: d.innings,
          finalSeq: d.finalSeq,
          battingTeam: d.battingTeam,
          bowlingTeam: d.bowlingTeam,
          finalScore: d.finalScore,
          topBatter: d.topBatter,
          topBowler: d.topBowler,
          summary: d.summary,
          highlights: d.highlights,
          status: d.status,
          source: d.source,
          aiModel: d.aiModel,
          generatedAt: d.generatedAt,
        })),
      });
    } catch (error) {
      return next(error);
    }
  }

  /**
   * GET /api/admin/ai-stats
   * Admin-only real operational AI metrics (zero keys, prompts, or private questions).
   */
  async function getAdminAiStats(_req, res, next) {
    try {
      const matchId = env.DEMO_MATCH_ID;
      const [ballStatusAgg, aiLatencyAgg, generatedSummaries] = await Promise.all([
        Ball.aggregate([
          { $match: { matchId } },
          { $group: { _id: '$commentaryStatus', count: { $sum: 1 } } },
        ]),
        Ball.aggregate([
          { $match: { matchId, commentarySource: 'ai', aiLatencyMs: { $ne: null } } },
          { $group: { _id: null, avg: { $avg: '$aiLatencyMs' } } },
        ]),
        InningsSummary.countDocuments({ matchId, status: 'generated' }),
      ]);

      const commentaryCounts = {
        pending: 0,
        processing: 0,
        generated: 0,
        failed: 0,
      };
      let totalJobs = 0;
      for (const row of ballStatusAgg) {
        if (row._id in commentaryCounts) commentaryCounts[row._id] = row.count;
        totalJobs += row.count;
      }

      const coveragePercent =
        totalJobs > 0
          ? Math.round((commentaryCounts.generated / totalJobs) * 10000) / 100
          : 0;

      const gemini = geminiService.getMetrics();
      const qa = getQaMetrics();
      const qaRateStats = qaRateLimiter.getStats();

      return res.status(200).json({
        matchId,
        gemini: {
          configured: gemini.configured,
          model: gemini.model,
          requests: gemini.requests,
          failures: gemini.failures,
          timeouts: gemini.timeouts,
          quotaErrors: gemini.quotaErrors,
          retries: gemini.retries,
          avgLatencyMs: gemini.avgLatencyMs,
          tokenUsage: gemini.tokenUsage,
        },
        commentary: {
          totalJobs,
          pendingJobs: commentaryCounts.pending,
          processingJobs: commentaryCounts.processing,
          generatedCount: commentaryCounts.generated,
          failedCount: commentaryCounts.failed,
          queueBacklog: commentaryCounts.pending + commentaryCounts.processing,
          coveragePercent,
          avgGenerationLatencyMs: Math.round((aiLatencyAgg[0]?.avg ?? 0) * 100) / 100,
          batchSize: env.AI_COMMENTARY_BATCH_SIZE,
          concurrency: env.AI_COMMENTARY_CONCURRENCY,
          enabled: env.AI_COMMENTARY_ENABLED,
        },
        qa: {
          ...qa,
          rateLimitRejections: qaRateStats.rejections,
          rateLimitConfig: {
            maxAttempts: qaRateStats.maxAttempts,
            windowMs: qaRateStats.windowMs,
          },
        },
        summaries: {
          generatedCount: generatedSummaries,
          enabled: env.AI_SUMMARY_ENABLED,
        },
      });
    } catch (error) {
      return next(error);
    }
  }

  return { askMatch, getMatchSummaries, getAdminAiStats };
}
