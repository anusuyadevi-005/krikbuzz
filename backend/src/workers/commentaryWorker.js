import { env } from '../config/env.js';
import Ball from '../models/Ball.js';
import InningsSummary from '../models/InningsSummary.js';
import Match from '../models/Match.js';
import { generateBatchCommentary } from '../services/ai/commentaryService.js';
import {
  buildInningsSummaryContext,
  generateInningsSummaryWithAi,
  scheduleInningsSummaryJob,
} from '../services/ai/inningsSummaryService.js';
import { eventBus as defaultEventBus } from '../services/eventBus.js';
import { geminiService as defaultGeminiService } from '../services/geminiService.js';
import { redisPubSubService } from '../services/redis/pubSubService.js';

const LEASE_DURATION_MS = 30_000;

/**
 * Durable MongoDB-backed background worker for asynchronous:
 * 1. Micro-batched AI ball-by-ball commentary (`Ball` collection with atomic leases).
 * 2. AI innings summaries (`InningsSummary` collection, G2 requirement).
 *
 * Guarantees:
 * - Never blocks the cricket simulator or live ball WebSocket broadcasts.
 * - Never increments cricket ball sequence numbers.
 * - Never overwrites already generated AI commentary.
 * - Self-recovers expired processing leases after backend crashes/restarts.
 * - Bounded concurrency & controlled exponential-backoff retries.
 */
export class CommentaryWorker {
  constructor({
    matchId = env.DEMO_MATCH_ID,
    geminiService = defaultGeminiService,
    eventBus = defaultEventBus,
    batchSize = env.AI_COMMENTARY_BATCH_SIZE,
    concurrency = env.AI_COMMENTARY_CONCURRENCY,
    maxRetries = env.AI_MAX_RETRIES,
    pollIntervalMs = 6000,
    commentaryEnabled = env.AI_COMMENTARY_ENABLED,
    summaryEnabled = env.AI_SUMMARY_ENABLED,
    batchGenerator = generateBatchCommentary,
    summaryGenerator = generateInningsSummaryWithAi,
  } = {}) {
    this.matchId = matchId;
    this.geminiService = geminiService;
    this.eventBus = eventBus;
    this.batchSize = batchSize;
    this.concurrency = concurrency;
    this.maxRetries = maxRetries;
    this.pollIntervalMs = pollIntervalMs;
    this.commentaryEnabled = commentaryEnabled;
    this.summaryEnabled = summaryEnabled;
    this.batchGenerator = batchGenerator;
    this.summaryGenerator = summaryGenerator;

    this._running = false;
    this._timer = null;
    this._activeWorkers = 0;
    this._unsubscribers = [];
  }

  start() {
    if (this._running) return;
    this._running = true;

    const onInningsCompleted = (payload) => {
      if (payload?.matchId !== this.matchId) return;
      setImmediate(() => {
        scheduleInningsSummaryJob({
          matchId: payload.matchId,
          matchCycle: payload.matchCycle,
          innings: payload.innings,
        })
          .then(() => this.tick())
          .catch((err) => {
            console.error('[AIWorker] Failed to schedule innings summary:', err?.message || err);
          });
      });
    };

    const onBallCreated = (payload) => {
      if (payload?.matchId !== this.matchId) return;
      // Allow the 6s poll loop to accumulate micro-batches (batchSize=4) instead of
      // burning 1 Gemini API call per ball and starving interactive chat moderation RPM.
      if (this.commentaryEnabled && this.geminiService.isConfigured()) {
        Ball.countDocuments({
          matchId: this.matchId,
          commentaryStatus: 'pending',
        })
          .then((pendingCount) => {
            if (pendingCount >= this.batchSize) {
              return this.tick();
            }
            return null;
          })
          .catch((err) => {
            console.warn('[AIWorker] Batch check error (will retry):', err?.message || err);
          });
      }
    };

    this.eventBus.on('innings:completed', onInningsCompleted);
    this.eventBus.on('ball:created', onBallCreated);
    this._unsubscribers.push(
      () => this.eventBus.off('innings:completed', onInningsCompleted),
      () => this.eventBus.off('ball:created', onBallCreated)
    );

    this._schedulePoll();
  }

  _schedulePoll() {
    if (!this._running) return;
    this._timer = setTimeout(() => {
      this._timer = null;
      this.tick()
        .catch((err) => {
          console.warn('[AIWorker] Poll tick error (will retry):', err?.message || err);
        })
        .finally(() => this._schedulePoll());
    }, this.pollIntervalMs);
    if (typeof this._timer.unref === 'function') {
      this._timer.unref();
    }
  }

  async stop() {
    this._running = false;
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    for (const unsub of this._unsubscribers) unsub();
    this._unsubscribers = [];
  }

  async tick() {
    if (!this._running) return;
    if (this.commentaryEnabled && this.geminiService.isConfigured()) {
      while (this._activeWorkers < this.concurrency) {
        const claimed = await this.claimCommentaryBatch();
        if (claimed.length === 0) break;
        this._activeWorkers += 1;
        this.processCommentaryBatch(claimed)
          .catch((err) => {
            console.error('[AIWorker] Commentary batch error:', err?.message || err);
          })
          .finally(() => {
            this._activeWorkers -= 1;
          });
      }
    }

    await this.processPendingSummaries();
  }

  /**
   * Atomically claims up to `batchSize` pending balls (or expired leases from crashed workers).
   */
  async claimCommentaryBatch() {
    const now = new Date();
    const leaseUntil = new Date(now.getTime() + LEASE_DURATION_MS);
    const claimed = [];

    for (let i = 0; i < this.batchSize; i += 1) {
      const doc = await Ball.findOneAndUpdate(
        {
          matchId: this.matchId,
          commentarySource: { $ne: 'ai' },
          $or: [
            {
              commentaryStatus: 'pending',
              $or: [{ nextRetryAt: null }, { nextRetryAt: { $lte: now } }],
            },
            {
              commentaryStatus: 'processing',
              processingLeaseUntil: { $lte: now },
            },
          ],
        },
        {
          $set: {
            commentaryStatus: 'processing',
            processingLeaseUntil: leaseUntil,
          },
          $inc: { commentaryAttempts: 1 },
        },
        {
          sort: { seq: 1 },
          new: true,
        }
      ).lean();

      if (!doc) break;
      claimed.push(doc);
    }

    return claimed;
  }

  async processCommentaryBatch(balls) {
    if (balls.length === 0) return;

    const match = await Match.findOne({ matchId: this.matchId }).select('teams').lean();
    let results;

    try {
      results = await this.batchGenerator(balls, match?.teams, {
        geminiService: this.geminiService,
      });
    } catch {
      // Schedule exponential backoff retry (or mark failed if attempts exhausted).
      for (const ball of balls) {
        await this._markCommentaryFailure(ball);
      }
      return;
    }

    const now = new Date();
    for (const ball of balls) {
      const item = results.get(ball.seq);
      if (item?.ok) {
        // Guard against overwriting existing valid AI commentary.
        const updated = await Ball.findOneAndUpdate(
          { _id: ball._id, commentarySource: { $ne: 'ai' } },
          {
            $set: {
              fallbackCommentary: ball.fallbackCommentary || ball.commentary,
              commentary: item.commentary,
              commentaryStatus: 'generated',
              commentarySource: 'ai',
              commentaryGeneratedAt: now,
              processingLeaseUntil: null,
              nextRetryAt: null,
              aiModel: item.aiModel || this.geminiService.model,
              aiLatencyMs: item.aiLatencyMs ?? 0,
            },
          },
          { new: true }
        ).lean();

        if (updated) {
          const payload = {
            type: 'commentary_update',
            matchId: updated.matchId,
            matchCycle: updated.matchCycle,
            ballSeq: updated.seq,
            commentary: updated.commentary,
            source: 'ai',
          };
          if (this.eventBus === defaultEventBus) {
            redisPubSubService.publish('commentary:update', payload);
          } else {
            this.eventBus.safeEmit('commentary:update', payload);
          }
        }
      } else {
        await this._markCommentaryFailure(ball);
      }
    }
  }

  async _markCommentaryFailure(ball) {
    const attempts = ball.commentaryAttempts || 1;
    if (attempts >= this.maxRetries) {
      await Ball.updateOne(
        { _id: ball._id, commentarySource: { $ne: 'ai' } },
        {
          $set: {
            commentaryStatus: 'failed',
            commentarySource: 'deterministic',
            fallbackCommentary: ball.fallbackCommentary || ball.commentary,
            processingLeaseUntil: null,
            nextRetryAt: null,
          },
        }
      );
      return;
    }

    const backoffMs = Math.min(2000 * 2 ** (attempts - 1), 30_000);
    await Ball.updateOne(
      { _id: ball._id, commentarySource: { $ne: 'ai' } },
      {
        $set: {
          commentaryStatus: 'pending',
          processingLeaseUntil: null,
          nextRetryAt: new Date(Date.now() + backoffMs),
        },
      }
    );
  }

  /**
   * Processes pending/expired-lease innings summary jobs.
   * Uses deterministic fallback when Gemini is not configured so summaries stay available.
   */
  async processPendingSummaries() {
    const now = new Date();
    const leaseUntil = new Date(now.getTime() + LEASE_DURATION_MS);

    const job = await InningsSummary.findOneAndUpdate(
      {
        matchId: this.matchId,
        $or: [
          {
            status: 'pending',
            $or: [{ nextRetryAt: null }, { nextRetryAt: { $lte: now } }],
          },
          {
            status: 'processing',
            processingLeaseUntil: { $lte: now },
          },
        ],
      },
      {
        $set: { status: 'processing', processingLeaseUntil: leaseUntil },
        $inc: { attempts: 1 },
      },
      { sort: { matchCycle: 1, innings: 1 }, new: true }
    ).lean();

    if (!job) return null;

    const built = await buildInningsSummaryContext({
      matchId: job.matchId,
      matchCycle: job.matchCycle,
      innings: job.innings,
    });
    if (!built) return null;

    let finalSummary = built.fallbackSummary;
    let finalHighlights = built.fallbackHighlights;
    let source = 'deterministic';
    let aiModel = null;
    let aiLatencyMs = null;

    if (this.summaryEnabled && this.geminiService.isConfigured()) {
      try {
        const aiResult = await this.summaryGenerator(built, {
          geminiService: this.geminiService,
        });
        finalSummary = aiResult.summary;
        finalHighlights = aiResult.highlights;
        source = 'ai';
        aiModel = aiResult.aiModel;
        aiLatencyMs = aiResult.aiLatencyMs;
      } catch (err) {
        if (job.attempts < this.maxRetries) {
          await InningsSummary.updateOne(
            { _id: job._id },
            {
              $set: {
                status: 'pending',
                processingLeaseUntil: null,
                nextRetryAt: new Date(Date.now() + 2000 * 2 ** (job.attempts - 1)),
                lastError: err?.message || 'AI summary retry scheduled',
              },
            }
          );
          return null;
        }
      }
    }

    const updated = await InningsSummary.findOneAndUpdate(
      { _id: job._id },
      {
        $set: {
          summary: finalSummary,
          highlights: finalHighlights,
          status: 'generated',
          source,
          aiModel,
          aiLatencyMs,
          processingLeaseUntil: null,
          nextRetryAt: null,
          generatedAt: new Date(),
        },
      },
      { new: true }
    ).lean();

    const summaryPayload = {
      type: 'innings_summary',
      matchId: updated.matchId,
      matchCycle: updated.matchCycle,
      innings: updated.innings,
      summary: updated.summary,
      highlights: updated.highlights,
      source: updated.source,
    };
    if (this.eventBus === defaultEventBus) {
      redisPubSubService.publish('innings:summary', summaryPayload);
    } else {
      this.eventBus.safeEmit('innings:summary', summaryPayload);
    }

    return updated;
  }
}

export const commentaryWorker = new CommentaryWorker();
