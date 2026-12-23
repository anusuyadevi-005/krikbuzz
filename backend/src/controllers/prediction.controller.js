import {
  getLeaderboard,
  getMyPredictions,
  getPredictionWindow,
  submitPrediction,
} from '../services/predictionService.js';
import { formatZodErrors, predictionSchema } from '../utils/validators.js';

function parseOptionalPositiveInt(raw) {
  if (raw === undefined || raw === '') return null;
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return Number.NaN;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : Number.NaN;
}

/**
 * POST /api/matches/:id/predictions
 * Authenticated fan submits a next-over run-bucket prediction.
 */
export async function createPrediction(req, res, next) {
  try {
    const parsed = predictionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: 'Invalid prediction payload',
        details: formatZodErrors(parsed.error),
      });
    }

    const rawCycleHeader = req.headers['x-match-cycle'];
    let expectedMatchCycle = null;
    if (rawCycleHeader !== undefined) {
      const parsedHeader = parseOptionalPositiveInt(String(rawCycleHeader));
      if (Number.isNaN(parsedHeader)) {
        return res.status(400).json({
          error: 'Bad Request',
          message: 'Header "x-match-cycle" must be a positive integer.',
        });
      }
      expectedMatchCycle = parsedHeader;
    }

    const prediction = await submitPrediction({
      userId: req.user.id,
      matchId: req.params.id,
      innings: parsed.data.innings,
      over: parsed.data.over,
      bucket: parsed.data.bucket,
      expectedMatchCycle,
    });

    return res.status(201).json({ prediction });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/matches/:id/predictions/me
 * Returns the authenticated fan's prediction history and summary.
 */
export async function getMyMatchPredictions(req, res, next) {
  try {
    const matchCycle = parseOptionalPositiveInt(req.query.matchCycle);
    const innings = parseOptionalPositiveInt(req.query.innings);

    if (Number.isNaN(matchCycle) || Number.isNaN(innings) || (innings !== null && innings > 2)) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Invalid filter query parameter.',
      });
    }

    const allowedStatuses = ['pending', 'locked', 'scored', 'cancelled'];
    const rawStatus = req.query.status ? String(req.query.status) : null;
    if (rawStatus && !allowedStatuses.includes(rawStatus)) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Invalid status filter.',
      });
    }

    const result = await getMyPredictions({
      userId: req.user.id,
      matchId: req.params.id,
      matchCycle,
      innings,
      status: rawStatus,
    });

    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/matches/:id/prediction-window
 * Public endpoint returning authoritative prediction-window state.
 */
export async function getMatchPredictionWindow(req, res, next) {
  try {
    const window = await getPredictionWindow(req.params.id);
    return res.status(200).json(window);
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/matches/:id/leaderboard
 * Public leaderboard aggregated strictly from persisted scored predictions.
 */
export async function getMatchLeaderboard(req, res, next) {
  try {
    const scope = req.query.scope === 'all' ? 'all' : 'cycle';
    const matchCycle = parseOptionalPositiveInt(req.query.matchCycle);
    const page = parseOptionalPositiveInt(req.query.page) ?? 1;
    const limit = parseOptionalPositiveInt(req.query.limit) ?? 50;

    if (
      Number.isNaN(matchCycle) ||
      Number.isNaN(page) ||
      Number.isNaN(limit)
    ) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Invalid leaderboard query parameter.',
      });
    }

    const data = await getLeaderboard({
      matchId: req.params.id,
      matchCycle,
      scope,
      page,
      limit,
    });

    return res.status(200).json(data);
  } catch (error) {
    return next(error);
  }
}
