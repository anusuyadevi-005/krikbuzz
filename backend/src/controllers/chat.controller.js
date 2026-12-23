import { getChatHistory, submitChatMessage } from '../services/chatService.js';
import { chatMessageSchema, formatZodErrors } from '../utils/validators.js';

function parseOptionalNonNegInt(raw) {
  if (raw === undefined || raw === '') return null;
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return Number.NaN;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : Number.NaN;
}

/**
 * Creates chat route handlers with optional injectable rate limiter & moderator
 * for deterministic isolated testing.
 */
export function createChatControllers(options = {}) {
  async function postChatMessage(req, res, next) {
    try {
      const parsed = chatMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Validation Error',
          message: 'Invalid chat message',
          details: formatZodErrors(parsed.error),
        });
      }

      const result = await submitChatMessage({
        user: req.user,
        matchId: req.params.id,
        text: parsed.data.text,
        rateLimiter: options.rateLimiter,
        moderator: options.moderator,
      });

      if (result.headers) {
        for (const [key, value] of Object.entries(result.headers)) {
          res.set(key, value);
        }
      }

      return res.status(result.statusCode).json(result.body);
    } catch (error) {
      return next(error);
    }
  }

  async function getMatchChatHistory(req, res, next) {
    try {
      const since = parseOptionalNonNegInt(req.query.since);
      const before = parseOptionalNonNegInt(req.query.before);
      const limit = parseOptionalNonNegInt(req.query.limit) ?? 50;

      if (Number.isNaN(since) || Number.isNaN(before) || Number.isNaN(limit) || limit < 1) {
        return res.status(400).json({
          error: 'Bad Request',
          message: 'Invalid chat history query parameters.',
        });
      }

      const history = await getChatHistory({
        matchId: req.params.id,
        since,
        before,
        limit,
      });

      return res.status(200).json(history);
    } catch (error) {
      return next(error);
    }
  }

  return { postChatMessage, getMatchChatHistory };
}
