import { nextChatSeq } from '../models/ChatCounter.js';
import ChatMessage from '../models/ChatMessage.js';
import Match from '../models/Match.js';
import ModerationAudit from '../models/ModerationAudit.js';
import { defaultChatRateLimiter } from '../middleware/chatRateLimiter.js';
import { eventBus as defaultEventBus } from './eventBus.js';
import { geminiService as defaultGeminiService } from './geminiService.js';
import { hashModerationText, moderateChatMessage } from './moderationService.js';
import { RedisRateLimiter } from './redis/rateLimiter.js';
import { redisPubSubService } from './redis/pubSubService.js';

export const distributedChatRateLimiter = new RedisRateLimiter({
  prefix: 'chat',
  maxAttempts: 5,
  windowMs: 10_000,
  fallback: defaultChatRateLimiter,
});

const DEFAULT_HISTORY_LIMIT = 50;
const MAX_HISTORY_LIMIT = 100;

/**
 * Submits a fan chat message through the full Phase 6 pipeline:
 * 1. Validate match exists (404)
 * 2. Rate-limit by authenticated userId BEFORE calling Gemini (429 + Retry-After)
 * 3. Deterministic safety checks + async Gemini moderation (422 / 503)
 * 4. Allocate separate monotonic `chatSeq` and persist ChatMessage
 * 5. Record privacy-preserving ModerationAudit entry
 * 6. Broadcast `{ type: 'chat', matchId, chatSeq, message }` on EventBus -> WebSocket hub
 */
export async function submitChatMessage({
  user,
  matchId,
  text,
  rateLimiter = distributedChatRateLimiter,
  moderator = moderateChatMessage,
  eventBus = defaultEventBus,
}) {
  const match = await Match.findOne({ matchId }).select('matchId matchCycle').lean();
  if (!match) {
    const err = new Error(`Match "${matchId}" not found`);
    err.statusCode = 404;
    err.name = 'Not Found';
    throw err;
  }

  // Sliding-window rate limit (5 attempts / 10s per authenticated user).
  // Works seamlessly with sync local limiter OR async Redis Lua limiter.
  // Counted BEFORE moderation so abusive spam cannot burn Gemini quota.
  const limit = await rateLimiter.consume(user.id);
  if (!limit.allowed) {
    return {
      ok: false,
      statusCode: 429,
      headers: { 'Retry-After': String(limit.retryAfterSeconds) },
      body: {
        error: 'RATE_LIMIT_EXCEEDED',
        message: 'You can send up to 5 messages every 10 seconds.',
        retryAfterMs: limit.retryAfterMs,
      },
    };
  }

  const textHash = hashModerationText(text);
  let modResult;

  try {
    modResult = await moderator(text);
  } catch (error) {
    // Fail closed: record safe error audit and return HTTP 503. Never silently approve!
    await ModerationAudit.create({
      matchId,
      userId: user.id,
      decision: 'error',
      source: 'gemini',
      category: 'error',
      reason: 'Moderation service unavailable',
      textHash,
      latencyMs: 0,
    }).catch(() => {});

    return {
      ok: false,
      statusCode: 503,
      body: {
        error: 'MODERATION_UNAVAILABLE',
        message:
          error?.message ||
          'Moderation service is temporarily unavailable. Please try again shortly.',
      },
    };
  }

  if (!modResult?.allowed) {
    await ModerationAudit.create({
      matchId,
      userId: user.id,
      decision: 'rejected',
      source: modResult?.source === 'deterministic' ? 'deterministic' : 'gemini',
      category: modResult?.category || 'harassment',
      reason: String(modResult?.reason || 'Violated community guidelines').slice(0, 240),
      textHash,
      latencyMs: Math.max(0, modResult?.latencyMs || 0),
    }).catch(() => {});

    return {
      ok: false,
      statusCode: 422,
      body: {
        error: 'MESSAGE_REJECTED',
        message: 'Your message does not meet the community guidelines.',
        category: modResult?.category || 'harassment',
      },
    };
  }

  // Persist approved message with dedicated monotonic `chatSeq`.
  const chatSeq = await nextChatSeq(matchId);
  const created = await ChatMessage.create({
    matchId,
    matchCycle: match.matchCycle,
    userId: user.id,
    senderName: user.name,
    senderRole: user.role,
    text,
    chatSeq,
    moderationStatus: 'approved',
  });

  await ModerationAudit.create({
    matchId,
    userId: user.id,
    decision: 'approved',
    source: modResult?.source === 'deterministic' ? 'deterministic' : 'gemini',
    category: 'safe',
    reason: String(modResult?.reason || 'Approved cricket discussion').slice(0, 240),
    textHash,
    latencyMs: Math.max(0, modResult?.latencyMs || 0),
  }).catch(() => {});

  const publicMsg = created.toPublicJSON();

  const chatEventPayload = {
    type: 'chat',
    matchId,
    chatSeq: publicMsg.chatSeq,
    message: {
      id: publicMsg.id,
      sender: publicMsg.sender,
      text: publicMsg.text,
      createdAt: publicMsg.createdAt,
    },
  };

  // Broadcast ONLY after MongoDB persistence succeeds (cross-instance via Redis when enabled).
  if (eventBus === defaultEventBus) {
    redisPubSubService.publish('chat:created', chatEventPayload);
  } else {
    eventBus.safeEmit('chat:created', chatEventPayload);
  }

  return {
    ok: true,
    statusCode: 201,
    body: {
      message: publicMsg,
    },
  };
}

/**
 * Retrieves approved public chat messages in ascending chronological order.
 * Supports:
 * - `?since=100`  -> recover missed messages strictly after chatSeq 100
 * - `?before=100` -> paginate backwards for older messages strictly before chatSeq 100
 * - `?limit=50`   -> page size (default 50, max 100)
 */
export async function getChatHistory({ matchId, since = null, before = null, limit = DEFAULT_HISTORY_LIMIT }) {
  const matchExists = await Match.exists({ matchId });
  if (!matchExists) {
    const err = new Error(`Match "${matchId}" not found`);
    err.statusCode = 404;
    err.name = 'Not Found';
    throw err;
  }

  const safeLimit = Math.min(MAX_HISTORY_LIMIT, Math.max(1, limit));
  const query = { matchId, moderationStatus: 'approved' };

  if (since !== null) {
    query.chatSeq = { $gt: since };
    const docs = await ChatMessage.find(query)
      .sort({ chatSeq: 1 })
      .limit(safeLimit + 1)
      .lean();

    const hasMore = docs.length > safeLimit;
    const sliced = hasMore ? docs.slice(0, safeLimit) : docs;
    return {
      messages: sliced.map(formatLeanChatMessage),
      pagination: {
        limit: safeLimit,
        hasMore,
        nextSince: sliced.length > 0 ? sliced[sliced.length - 1].chatSeq : since,
        nextBefore: sliced.length > 0 ? sliced[0].chatSeq : null,
        lastChatSeq: sliced.length > 0 ? sliced[sliced.length - 1].chatSeq : since,
      },
    };
  }

  if (before !== null) {
    query.chatSeq = { $lt: before };
  }

  const docsDesc = await ChatMessage.find(query)
    .sort({ chatSeq: -1 })
    .limit(safeLimit + 1)
    .lean();

  const hasMore = docsDesc.length > safeLimit;
  const slicedAsc = (hasMore ? docsDesc.slice(0, safeLimit) : docsDesc).reverse();

  return {
    messages: slicedAsc.map(formatLeanChatMessage),
    pagination: {
      limit: safeLimit,
      hasMore,
      nextBefore: slicedAsc.length > 0 ? slicedAsc[0].chatSeq : null,
      lastChatSeq: slicedAsc.length > 0 ? slicedAsc[slicedAsc.length - 1].chatSeq : 0,
    },
  };
}

function formatLeanChatMessage(doc) {
  return {
    id: doc._id.toString(),
    matchId: doc.matchId,
    chatSeq: doc.chatSeq,
    sender: {
      id: doc.userId.toString(),
      name: doc.senderName,
      role: doc.senderRole,
    },
    text: doc.text,
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : doc.createdAt,
  };
}

/**
 * Soft-removes a previously approved chat message (preserving audit trail)
 * and broadcasts `{ type: 'chat_removed', matchId, messageId, chatSeq }`.
 */
export async function removeChatMessage({ messageId, adminId, eventBus = defaultEventBus }) {
  const updated = await ChatMessage.findOneAndUpdate(
    { _id: messageId, moderationStatus: 'approved' },
    {
      $set: {
        moderationStatus: 'removed',
        removedAt: new Date(),
        removedBy: adminId,
      },
    },
    { new: true }
  ).lean();

  if (!updated) {
    const err = new Error('Chat message not found or already removed');
    err.statusCode = 404;
    err.name = 'Not Found';
    throw err;
  }

  const removalPayload = {
    type: 'chat_removed',
    matchId: updated.matchId,
    messageId: updated._id.toString(),
    chatSeq: updated.chatSeq,
  };

  if (eventBus === defaultEventBus) {
    redisPubSubService.publish('chat:removed', removalPayload);
  } else {
    eventBus.safeEmit('chat:removed', removalPayload);
  }

  return {
    id: updated._id.toString(),
    matchId: updated.matchId,
    chatSeq: updated.chatSeq,
    moderationStatus: updated.moderationStatus,
  };
}

/**
 * Returns real chat & moderation operational metrics for the admin dashboard.
 * Never exposes API keys or abusive text content.
 */
export async function getAdminChatStats({
  matchId = 'demo',
  rateLimiter = defaultChatRateLimiter,
  geminiService = defaultGeminiService,
} = {}) {
  const [approvedMessages, removedMessages, auditSummary, categoryAgg, sourceAgg] =
    await Promise.all([
      ChatMessage.countDocuments({ matchId, moderationStatus: 'approved' }),
      ChatMessage.countDocuments({ matchId, moderationStatus: 'removed' }),
      ModerationAudit.aggregate([
        { $match: { matchId } },
        {
          $group: {
            _id: '$decision',
            count: { $sum: 1 },
            avgLatencyMs: { $avg: '$latencyMs' },
          },
        },
      ]),
      ModerationAudit.aggregate([
        { $match: { matchId, decision: 'rejected' } },
        { $group: { _id: '$category', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),
      ModerationAudit.aggregate([
        { $match: { matchId, decision: 'rejected' } },
        { $group: { _id: '$source', count: { $sum: 1 } } },
      ]),
    ]);

  const decisions = { approved: 0, rejected: 0, error: 0 };
  let totalLatency = 0;
  let totalAudited = 0;
  for (const row of auditSummary) {
    if (row._id in decisions) decisions[row._id] = row.count;
    totalLatency += (row.avgLatencyMs || 0) * row.count;
    totalAudited += row.count;
  }

  const rejectionCategories = {};
  for (const row of categoryAgg) {
    rejectionCategories[row._id] = row.count;
  }

  const rejectionSources = { deterministic: 0, gemini: 0 };
  for (const row of sourceAgg) {
    if (row._id in rejectionSources) rejectionSources[row._id] = row.count;
  }

  const geminiMetrics = geminiService.getMetrics();
  const limiterStats = rateLimiter.getStats();

  return {
    matchId,
    totalApprovedMessages: approvedMessages,
    totalRemovedMessages: removedMessages,
    totalRejectedMessages: decisions.rejected,
    rejectionCategories,
    rejectionSources,
    rateLimitRejections: limiterStats.rejections,
    geminiRequests: geminiMetrics.requests,
    moderationFailures: geminiMetrics.failures + decisions.error,
    avgModerationResponseMs:
      geminiMetrics.avgLatencyMs > 0
        ? geminiMetrics.avgLatencyMs
        : totalAudited > 0
          ? Math.round((totalLatency / totalAudited) * 100) / 100
          : 0,
    serviceStatus: geminiMetrics.configured ? 'configured' : 'missing_api_key',
    geminiModel: geminiMetrics.model,
    rateLimitConfig: {
      maxAttempts: limiterStats.maxAttempts,
      windowMs: limiterStats.windowMs,
    },
  };
}
