import mongoose from 'mongoose';
import {
  PREDICTION_BUCKETS,
  calculateAccuracy,
  getRunBucket,
  scorePrediction,
  toInternalOver,
  toPublicOver,
} from '../engine/predictionScoring.js';
import Ball from '../models/Ball.js';
import Match from '../models/Match.js';
import OverResult from '../models/OverResult.js';
import Prediction from '../models/Prediction.js';
import { eventBus as defaultEventBus } from './eventBus.js';
import { demoSimulator } from './matchSimulator.js';
import { redisPubSubService } from './redis/pubSubService.js';

function publishOrEmit(bus, eventName, payload) {
  if (bus === defaultEventBus) {
    redisPubSubService.publish(eventName, payload);
  } else {
    bus.safeEmit(eventName, payload);
  }
}

function createHttpError(statusCode, name, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.name = name;
  return error;
}

/**
 * Computes the server-authoritative prediction window for a match.
 *
 * Rules (1-based public over numbering, 1..20):
 * - Match completed -> window closed (`over: null`).
 * - Current over `K` has zero persisted deliveries (neither legal nor wide/no-ball) ->
 *   pre-over window for over `K` is OPEN (supports over 1 of every innings).
 * - Current over `K` has at least one persisted delivery -> over `K` is LOCKED;
 *   if `K < 20`, window is OPEN for `K + 1`; if `K === 20`, window is closed.
 */
export async function computePredictionWindow(matchDoc) {
  if (!matchDoc || matchDoc.status !== 'live') {
    return {
      matchId: matchDoc?.matchId ?? '',
      matchCycle: matchDoc?.matchCycle ?? 0,
      innings: matchDoc?.currentInnings ?? 1,
      over: null,
      status: 'closed',
      buckets: [...PREDICTION_BUCKETS],
    };
  }

  const maxOvers = matchDoc.maxOvers ?? 20;
  const activeZeroBasedOver = Math.floor(matchDoc.legalBalls / 6);

  if (activeZeroBasedOver >= maxOvers) {
    return {
      matchId: matchDoc.matchId,
      matchCycle: matchDoc.matchCycle,
      innings: matchDoc.currentInnings,
      over: null,
      status: 'closed',
      buckets: [...PREDICTION_BUCKETS],
    };
  }

  const activePublicOver = toPublicOver(activeZeroBasedOver);
  const firstDeliveryExists = Boolean(
    await Ball.exists({
      matchId: matchDoc.matchId,
      matchCycle: matchDoc.matchCycle,
      innings: matchDoc.currentInnings,
      over: activeZeroBasedOver,
    })
  );

  // If over K hasn't had ANY delivery yet (even a wide/no-ball), over K is open.
  // Once over K's first delivery occurs, over K is locked and K+1 opens.
  const openOver = firstDeliveryExists ? activePublicOver + 1 : activePublicOver;

  if (openOver > maxOvers) {
    return {
      matchId: matchDoc.matchId,
      matchCycle: matchDoc.matchCycle,
      innings: matchDoc.currentInnings,
      over: null,
      status: 'closed',
      buckets: [...PREDICTION_BUCKETS],
    };
  }

  return {
    matchId: matchDoc.matchId,
    matchCycle: matchDoc.matchCycle,
    innings: matchDoc.currentInnings,
    over: openOver,
    status: 'open',
    buckets: [...PREDICTION_BUCKETS],
  };
}

export async function getPredictionWindow(matchId) {
  const match = await Match.findOne({ matchId }).lean();
  if (!match) {
    throw createHttpError(404, 'Not Found', `Match "${matchId}" not found`);
  }
  return computePredictionWindow(match);
}

/**
 * Race-safe prediction submission.
 * Executes inside the EXACT SAME per-match serialized lock as automatic and admin
 * deliveries so submission and over-start locking can never race.
 */
export async function submitPrediction({
  userId,
  matchId,
  innings,
  over,
  bucket,
  expectedMatchCycle = null,
  simulator = demoSimulator,
}) {
  const exists = await Match.exists({ matchId });
  if (!exists) {
    throw createHttpError(404, 'Not Found', `Match "${matchId}" not found`);
  }

  const execute = async () => {
    const match = await Match.findOne({ matchId }).lean();
    if (!match) {
      throw createHttpError(404, 'Not Found', `Match "${matchId}" not found`);
    }

    if (expectedMatchCycle !== null && expectedMatchCycle !== match.matchCycle) {
      throw createHttpError(
        409,
        'Conflict',
        `Match cycle changed (expected ${expectedMatchCycle}, current ${match.matchCycle}). Please refresh and try again.`
      );
    }

    if (match.status !== 'live') {
      throw createHttpError(
        409,
        'Conflict',
        'Predictions are closed because the current match cycle has completed.'
      );
    }

    if (innings !== match.currentInnings) {
      throw createHttpError(
        409,
        'Conflict',
        `Predictions are only accepted for the current innings (${match.currentInnings}).`
      );
    }

    const window = await computePredictionWindow(match);
    if (window.status !== 'open' || window.over === null) {
      throw createHttpError(
        409,
        'Conflict',
        'No prediction window is currently open for this innings.'
      );
    }

    if (over < window.over) {
      throw createHttpError(
        409,
        'Conflict',
        `Prediction window for over ${over} is locked or already completed.`
      );
    }

    if (over > window.over) {
      throw createHttpError(
        409,
        'Conflict',
        `Over ${over} is not open for predictions yet. Currently open: over ${window.over}.`
      );
    }

    try {
      const prediction = await Prediction.create({
        userId,
        matchId,
        matchCycle: match.matchCycle,
        innings,
        over,
        bucket,
        status: 'pending',
        points: null,
      });

      return prediction.toPublicJSON();
    } catch (error) {
      if (error?.code === 11000) {
        throw createHttpError(
          409,
          'Conflict',
          `You have already submitted a prediction for innings ${innings}, over ${over}.`
        );
      }
      throw error;
    }
  };

  // Serialize against simulator ticks when targeting the simulator's match.
  if (simulator && matchId === simulator.matchId) {
    return simulator.runWithLock(execute);
  }
  return execute();
}

/**
 * Locks any pending predictions for an over as soon as its FIRST delivery occurs
 * (including illegal wides or no-balls). Safe & idempotent.
 */
export async function lockOverOnFirstDelivery(ball, eventBus = defaultEventBus) {
  const over1Based = toPublicOver(ball.over);
  const lockResult = await Prediction.updateMany(
    {
      matchId: ball.matchId,
      matchCycle: ball.matchCycle,
      innings: ball.innings,
      over: over1Based,
      status: 'pending',
    },
    {
      $set: {
        status: 'locked',
        lockedAt: ball.timestamp ? new Date(ball.timestamp) : new Date(),
      },
    }
  );

  // Only emit window transition when this is the first delivery of that over
  // (or when pending rows were actually transitioned to locked).
  const countInOver = await Ball.countDocuments({
    matchId: ball.matchId,
    matchCycle: ball.matchCycle,
    innings: ball.innings,
    over: ball.over,
  });

  if (countInOver === 1 || lockResult.modifiedCount > 0) {
    publishOrEmit(eventBus, 'prediction:window', {
      type: 'prediction_window',
      matchId: ball.matchId,
      matchCycle: ball.matchCycle,
      innings: ball.innings,
      over: over1Based,
      status: 'locked',
    });

    if (over1Based < 20) {
      publishOrEmit(eventBus, 'prediction:window', {
        type: 'prediction_window',
        matchId: ball.matchId,
        matchCycle: ball.matchCycle,
        innings: ball.innings,
        over: over1Based + 1,
        status: 'open',
      });
    }
  }
}

/**
 * Idempotent settlement for a completed over.
 * Always computes `actualRuns` directly from committed Ball docs (including ALL extras).
 * Conditional status update ensures repeated runs NEVER award points twice.
 */
export async function settleCompletedOver(
  { matchId, matchCycle, innings, over },
  eventBus = defaultEventBus
) {
  const over1Based = over; // 1-based public over (1..20)
  const internalOver = toInternalOver(over1Based);

  // Fast idempotency check
  const existing = await OverResult.findOne({
    matchId,
    matchCycle,
    innings,
    over: over1Based,
  }).lean();

  if (existing && existing.settlementStatus === 'settled') {
    return { alreadySettled: true, overResult: existing, settledCount: 0 };
  }

  const balls = await Ball.find({
    matchId,
    matchCycle,
    innings,
    over: internalOver,
  })
    .sort({ seq: 1 })
    .lean();

  if (balls.length === 0) {
    return { alreadySettled: false, overResult: null, settledCount: 0 };
  }

  const totalRuns = balls.reduce((sum, b) => sum + b.totalRuns, 0);
  const legalBalls = balls.filter((b) => b.isLegal).length;
  const firstSeq = balls[0].seq;
  const lastSeq = balls[balls.length - 1].seq;
  const actualBucket = getRunBucket(totalRuns);
  const completedAt = balls[balls.length - 1].timestamp || new Date();

  let overResultDoc;
  try {
    overResultDoc = await OverResult.findOneAndUpdate(
      { matchId, matchCycle, innings, over: over1Based },
      {
        $setOnInsert: {
          matchId,
          matchCycle,
          innings,
          over: over1Based,
          firstSeq,
          lastSeq,
          totalRuns,
          legalBalls,
          actualBucket,
          completionStatus: 'completed',
          completedAt,
          settlementStatus: 'pending',
        },
      },
      { upsert: true, new: true }
    );
  } catch (err) {
    if (err?.code === 11000) {
      overResultDoc = await OverResult.findOne({ matchId, matchCycle, innings, over: over1Based });
    } else {
      throw err;
    }
  }

  if (overResultDoc.settlementStatus === 'settled') {
    return { alreadySettled: true, overResult: overResultDoc.toObject(), settledCount: 0 };
  }

  try {
    const pendingPredictions = await Prediction.find({
      matchId,
      matchCycle,
      innings,
      over: over1Based,
      status: { $in: ['pending', 'locked'] },
    }).lean();

    const now = new Date();
    let settledCount = 0;

    for (const pred of pendingPredictions) {
      const { points, outcome } = scorePrediction(pred.bucket, actualBucket);
      // Conditional atomic update guarantees a prediction is scored AT MOST ONCE.
      const updated = await Prediction.findOneAndUpdate(
        {
          _id: pred._id,
          status: { $in: ['pending', 'locked'] },
        },
        {
          $set: {
            status: 'scored',
            actualRuns: totalRuns,
            actualBucket,
            points,
            outcome,
            scoredAt: now,
          },
        },
        { new: true }
      );
      if (updated) {
        settledCount += 1;
      }
    }

    const settledDoc = await OverResult.findOneAndUpdate(
      { _id: overResultDoc._id },
      {
        $set: {
          firstSeq,
          lastSeq,
          totalRuns,
          legalBalls,
          actualBucket,
          completionStatus: 'completed',
          settlementStatus: 'settled',
          settlementError: null,
          settledAt: now,
        },
      },
      { new: true }
    ).lean();

    publishOrEmit(eventBus, 'over:result', {
      type: 'over_result',
      matchId,
      matchCycle,
      innings,
      over: over1Based,
      actualRuns: totalRuns,
      actualBucket,
    });

    publishOrEmit(eventBus, 'leaderboard:update', {
      type: 'leaderboard_update',
      matchId,
      matchCycle,
    });

    return { alreadySettled: false, overResult: settledDoc, settledCount };
  } catch (error) {
    await OverResult.updateOne(
      { _id: overResultDoc._id },
      {
        $set: {
          settlementStatus: 'failed',
          settlementError: error?.message || 'Settlement failed',
        },
        $inc: { retryCount: 1 },
      }
    ).catch(() => {});
    throw error;
  }
}

/**
 * Handles innings completion:
 * - Incomplete active over (legalBalls < 6): persists OverResult('incomplete') and cancels
 *   any predictions for that over (0 points).
 * - Unplayed future overs (over > lastPlayedOver): cancels any stray pending/locked predictions.
 *
 * Chosen competition rule: incomplete overs and unplayed future overs are cancelled
 * and never contribute to points or accuracy denominator.
 */
export async function cancelUnplayedOversForInnings(
  { matchId, matchCycle, innings },
  eventBus = defaultEventBus
) {
  const inningsBalls = await Ball.find({ matchId, matchCycle, innings })
    .sort({ seq: 1 })
    .lean();

  if (inningsBalls.length === 0) return { cancelledCount: 0 };

  // Group deliveries by 0-based over
  const byOver = new Map();
  for (const b of inningsBalls) {
    if (!byOver.has(b.over)) byOver.set(b.over, []);
    byOver.get(b.over).push(b);
  }

  const maxPlayedZeroBased = Math.max(...byOver.keys());
  const lastOverBalls = byOver.get(maxPlayedZeroBased) || [];
  const lastOverLegalBalls = lastOverBalls.filter((b) => b.isLegal).length;
  const maxPlayedPublic = toPublicOver(maxPlayedZeroBased);

  let cancelFromOver = maxPlayedPublic + 1;

  if (lastOverLegalBalls < 6) {
    // Incomplete over — record OverResult as incomplete and cancel predictions for it.
    cancelFromOver = maxPlayedPublic;
    const totalRuns = lastOverBalls.reduce((sum, b) => sum + b.totalRuns, 0);

    await OverResult.findOneAndUpdate(
      { matchId, matchCycle, innings, over: maxPlayedPublic },
      {
        $setOnInsert: {
          matchId,
          matchCycle,
          innings,
          over: maxPlayedPublic,
          firstSeq: lastOverBalls[0].seq,
          lastSeq: lastOverBalls[lastOverBalls.length - 1].seq,
          totalRuns,
          legalBalls: lastOverLegalBalls,
          actualBucket: getRunBucket(totalRuns),
          completionStatus: 'incomplete',
          completedAt: lastOverBalls[lastOverBalls.length - 1].timestamp || new Date(),
          settlementStatus: 'settled',
          settledAt: new Date(),
        },
      },
      { upsert: true }
    );
  }

  const cancelRes = await Prediction.updateMany(
    {
      matchId,
      matchCycle,
      innings,
      over: { $gte: cancelFromOver },
      status: { $in: ['pending', 'locked'] },
    },
    {
      $set: {
        status: 'cancelled',
        points: 0,
        scoredAt: new Date(),
      },
    }
  );

  if (cancelRes.modifiedCount > 0) {
    publishOrEmit(eventBus, 'leaderboard:update', {
      type: 'leaderboard_update',
      matchId,
      matchCycle,
    });
  }

  return { cancelledCount: cancelRes.modifiedCount };
}

/**
 * Recovers any unsettled OverResult records and any completed overs discovered
 * directly in the persisted `balls` collection on backend startup.
 */
export async function recoverUnsettledOvers(matchId = 'demo', eventBus = defaultEventBus) {
  let recoveredCount = 0;

  // 1. Retry any OverResult stuck in 'pending' or 'failed'.
  const stuck = await OverResult.find({
    matchId,
    completionStatus: 'completed',
    settlementStatus: { $in: ['pending', 'failed'] },
  }).lean();

  for (const row of stuck) {
    const res = await settleCompletedOver(
      {
        matchId: row.matchId,
        matchCycle: row.matchCycle,
        innings: row.innings,
        over: row.over,
      },
      eventBus
    );
    if (!res.alreadySettled) recoveredCount += 1;
  }

  // 2. Scan persisted completed overs in `balls` (6 legal deliveries) lacking a settled OverResult.
  const completedOversAgg = await Ball.aggregate([
    { $match: { matchId, isLegal: true } },
    {
      $group: {
        _id: {
          matchCycle: '$matchCycle',
          innings: '$innings',
          over: '$over',
        },
        legalCount: { $sum: 1 },
      },
    },
    { $match: { legalCount: { $gte: 6 } } },
  ]);

  for (const entry of completedOversAgg) {
    const { matchCycle, innings, over } = entry._id;
    const publicOver = toPublicOver(over);
    const settledExists = await OverResult.exists({
      matchId,
      matchCycle,
      innings,
      over: publicOver,
      settlementStatus: 'settled',
    });

    if (!settledExists) {
      const res = await settleCompletedOver(
        { matchId, matchCycle, innings, over: publicOver },
        eventBus
      );
      if (!res.alreadySettled) recoveredCount += 1;
    }
  }

  return { recoveredCount };
}

/**
 * Aggregates the authoritative leaderboard strictly from persisted `scored` predictions.
 * Never exposes email addresses, password hashes, or private user fields.
 * Ranking: points DESC -> correctPredictions DESC -> userId ASC (deterministic tie-break).
 */
export async function getLeaderboard({
  matchId,
  matchCycle = null,
  scope = 'cycle',
  page = 1,
  limit = 50,
}) {
  const match = await Match.findOne({ matchId }).select('matchId matchCycle').lean();
  if (!match) {
    throw createHttpError(404, 'Not Found', `Match "${matchId}" not found`);
  }

  const targetCycle = scope === 'all' ? null : (matchCycle ?? match.matchCycle);
  const filter = {
    matchId,
    status: 'scored',
    ...(targetCycle !== null ? { matchCycle: targetCycle } : {}),
  };

  const pipeline = [
    { $match: filter },
    {
      $group: {
        _id: '$userId',
        points: { $sum: '$points' },
        totalPredictions: { $sum: 1 },
        correctPredictions: {
          $sum: { $cond: [{ $eq: ['$points', 10] }, 1, 0] },
        },
        adjacentPredictions: {
          $sum: { $cond: [{ $eq: ['$points', 3] }, 1, 0] },
        },
      },
    },
    {
      $lookup: {
        from: 'users',
        localField: '_id',
        foreignField: '_id',
        pipeline: [{ $project: { _id: 0, name: 1 } }],
        as: 'user',
      },
    },
    {
      $project: {
        _id: 0,
        userId: { $toString: '$_id' },
        name: { $ifNull: [{ $arrayElemAt: ['$user.name', 0] }, 'Unknown Fan'] },
        points: 1,
        totalPredictions: 1,
        correctPredictions: 1,
        adjacentPredictions: 1,
      },
    },
    {
      $sort: {
        points: -1,
        correctPredictions: -1,
        userId: 1,
      },
    },
  ];

  const allRows = await Prediction.aggregate(pipeline);
  const ranked = allRows.map((row, index) => ({
    rank: index + 1,
    userId: row.userId,
    name: row.name,
    points: row.points,
    totalPredictions: row.totalPredictions,
    correctPredictions: row.correctPredictions,
    adjacentPredictions: row.adjacentPredictions,
    accuracy: calculateAccuracy(row.correctPredictions, row.totalPredictions),
  }));

  const safePage = Math.max(1, Number.isInteger(page) ? page : 1);
  const safeLimit = Math.min(100, Math.max(1, Number.isInteger(limit) ? limit : 50));
  const start = (safePage - 1) * safeLimit;
  const paginated = ranked.slice(start, start + safeLimit);

  return {
    matchId,
    matchCycle: targetCycle,
    scope: scope === 'all' ? 'all' : 'cycle',
    leaderboard: paginated,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total: ranked.length,
    },
  };
}

/**
 * Returns the authenticated fan's prediction history and summary stats.
 */
export async function getMyPredictions({
  userId,
  matchId,
  matchCycle = null,
  innings = null,
  status = null,
}) {
  const match = await Match.findOne({ matchId }).select('matchId matchCycle').lean();
  if (!match) {
    throw createHttpError(404, 'Not Found', `Match "${matchId}" not found`);
  }

  const query = {
    userId: new mongoose.Types.ObjectId(userId),
    matchId,
  };
  if (matchCycle !== null) query.matchCycle = matchCycle;
  if (innings !== null) query.innings = innings;
  if (status) query.status = status;

  const [predictions, cycleLeaderboard] = await Promise.all([
    Prediction.find(query).sort({ createdAt: -1 }).lean(),
    getLeaderboard({ matchId, matchCycle: match.matchCycle, scope: 'cycle', page: 1, limit: 1000 }),
  ]);

  const myRow = cycleLeaderboard.leaderboard.find((row) => row.userId === userId);
  const scoredAll = await Prediction.find({
    userId: new mongoose.Types.ObjectId(userId),
    matchId,
    status: 'scored',
  }).lean();
  const totalSubmitted = await Prediction.countDocuments({
    userId: new mongoose.Types.ObjectId(userId),
    matchId,
  });

  const allScoredCorrect = scoredAll.filter((p) => p.points === 10).length;
  const allPoints = scoredAll.reduce((sum, p) => sum + (p.points || 0), 0);

  return {
    matchId,
    currentMatchCycle: match.matchCycle,
    predictions: predictions.map((p) => ({
      id: p._id.toString(),
      matchId: p.matchId,
      matchCycle: p.matchCycle,
      innings: p.innings,
      over: p.over,
      bucket: p.bucket,
      status: p.status,
      actualRuns: p.actualRuns,
      actualBucket: p.actualBucket,
      points: p.points,
      outcome: p.outcome,
      lockedAt: p.lockedAt,
      scoredAt: p.scoredAt,
      createdAt: p.createdAt,
    })),
    summary: {
      totalPoints: allPoints,
      totalSubmitted,
      scoredCount: scoredAll.length,
      correctPredictions: allScoredCorrect,
      accuracy: calculateAccuracy(allScoredCorrect, scoredAll.length),
      currentCycleRank: myRow?.rank ?? null,
    },
  };
}

/**
 * Real operational prediction & settlement metrics for the admin dashboard.
 * Never exposes PII or allows arbitrary point tampering.
 */
export async function getAdminPredictionStats(matchId = 'demo') {
  const [statusAgg, bucketAgg, pointsAgg, unsettledOvers, settlementFailures] =
    await Promise.all([
      Prediction.aggregate([
        { $match: { matchId } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      Prediction.aggregate([
        { $match: { matchId } },
        { $group: { _id: '$bucket', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 1 },
      ]),
      Prediction.aggregate([
        { $match: { matchId, status: 'scored' } },
        { $group: { _id: null, total: { $sum: '$points' } } },
      ]),
      OverResult.countDocuments({
        matchId,
        completionStatus: 'completed',
        settlementStatus: { $in: ['pending', 'failed'] },
      }),
      OverResult.countDocuments({
        matchId,
        settlementStatus: 'failed',
      }),
    ]);

  const counts = {
    pending: 0,
    locked: 0,
    scored: 0,
    cancelled: 0,
  };
  let totalPredictions = 0;

  for (const row of statusAgg) {
    if (row._id in counts) counts[row._id] = row.count;
    totalPredictions += row.count;
  }

  return {
    matchId,
    totalPredictions,
    pendingPredictions: counts.pending,
    lockedPredictions: counts.locked,
    scoredPredictions: counts.scored,
    cancelledPredictions: counts.cancelled,
    totalPointsAwarded: pointsAgg[0]?.total ?? 0,
    mostPopularBucket: bucketAgg[0]?._id ?? null,
    unsettledOvers,
    settlementFailures,
  };
}

/**
 * Subscribes asynchronous, non-blocking prediction locking & settlement listeners
 * to the internal EventBus. Scheduled via `setImmediate` so synchronous WebSocket
 * ball broadcasting ALWAYS runs first with zero added latency.
 */
export function attachPredictionEventListeners(eventBus = defaultEventBus) {
  const onBallCreated = (payload) => {
    const ball = payload?.ball;
    if (!ball) return;
    setImmediate(() => {
      lockOverOnFirstDelivery(ball, eventBus).catch((err) => {
        console.error('[Predictions] Failed to lock over predictions:', err?.message || err);
      });
    });
  };

  const onOverCompleted = (payload) => {
    if (!payload?.matchId || !Number.isInteger(payload.over)) return;
    setImmediate(() => {
      settleCompletedOver(
        {
          matchId: payload.matchId,
          matchCycle: payload.matchCycle,
          innings: payload.innings,
          over: toPublicOver(payload.over),
        },
        eventBus
      ).catch((err) => {
        console.error('[Predictions] Failed to settle completed over:', err?.message || err);
      });
    });
  };

  const onInningsCompleted = (payload) => {
    if (!payload?.matchId) return;
    setImmediate(() => {
      cancelUnplayedOversForInnings(
        {
          matchId: payload.matchId,
          matchCycle: payload.matchCycle,
          innings: payload.innings,
        },
        eventBus
      ).catch((err) => {
        console.error('[Predictions] Failed to cancel unplayed over predictions:', err?.message || err);
      });
    });
  };

  eventBus.on('ball:created', onBallCreated);
  eventBus.on('over:completed', onOverCompleted);
  eventBus.on('innings:completed', onInningsCompleted);

  return () => {
    eventBus.off('ball:created', onBallCreated);
    eventBus.off('over:completed', onOverCompleted);
    eventBus.off('innings:completed', onInningsCompleted);
  };
}
