import { env } from '../config/env.js';
import Ball from '../models/Ball.js';
import InningsStats from '../models/InningsStats.js';
import Match from '../models/Match.js';
import {
  buildRequiredInfo,
  formatBall,
  formatInningsStats,
  formatMatchSummary,
  formatScoreboard,
} from '../services/matchSerializer.js';
import { demoSimulator } from '../services/matchSimulator.js';

const RECENT_BALLS_LIMIT = 12;

/**
 * Strictly parses the `since` query parameter as a nonnegative safe integer.
 * Returns `{ ok: true, value }` or `{ ok: false, message }`.
 */
function parseSinceParam(rawSince) {
  if (rawSince === undefined || rawSince === '') {
    return { ok: true, value: 0 };
  }

  if (typeof rawSince !== 'string' || !/^\d+$/.test(rawSince)) {
    return {
      ok: false,
      message: 'Query parameter "since" must be a nonnegative integer.',
    };
  }

  const parsed = Number(rawSince);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return {
      ok: false,
      message: 'Query parameter "since" must be a nonnegative safe integer.',
    };
  }

  return { ok: true, value: parsed };
}

/**
 * GET /api/matches
 * Returns all matches (including the always-live `demo` match). Public endpoint.
 */
export async function listMatches(_req, res, next) {
  try {
    const matches = await Match.find({}).sort({ matchId: 1 }).lean();
    return res.status(200).json({
      matches: matches.map(formatMatchSummary),
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/matches/:id
 * Returns a consistent match snapshot with scoreboard, active players,
 * bounded batting/bowling scorecards, recent deliveries, and simulator status.
 */
export async function getMatchSnapshot(req, res, next) {
  try {
    const matchId = req.params.id;
    const match = await Match.findOne({ matchId }).lean();

    if (!match) {
      return res.status(404).json({
        error: 'Not Found',
        message: `Match "${matchId}" not found`,
      });
    }

    const [activeStats, innings1Stats, recentBallsDesc, totalStoredBalls] = await Promise.all([
      InningsStats.findOne({
        matchId,
        matchCycle: match.matchCycle,
        innings: match.currentInnings,
      }).lean(),
      match.currentInnings === 2
        ? InningsStats.findOne({
            matchId,
            matchCycle: match.matchCycle,
            innings: 1,
          }).lean()
        : Promise.resolve(null),
      Ball.find({
        matchId,
        seq: { $lte: match.lastSeq },
      })
        .sort({ seq: -1 })
        .limit(RECENT_BALLS_LIMIT)
        .lean(),
      Ball.countDocuments({ matchId }),
    ]);

    const currentBatter = activeStats?.batting.find((b) => b.name === match.striker) || null;
    const nonStriker = activeStats?.batting.find((b) => b.name === match.nonStriker) || null;
    const currentBowler = activeStats?.bowling.find((b) => b.name === match.currentBowler) || null;

    return res.status(200).json({
      match: {
        id: match.matchId,
        matchId: match.matchId,
        matchCycle: match.matchCycle,
        title: match.title,
        format: match.format,
        isSimulated: match.isSimulated,
        status: match.status,
        innings: match.currentInnings,
        battingTeam: match.currentBattingTeam,
        bowlingTeam: match.currentBowlingTeam,
        teams: match.teams,
        score: formatScoreboard(match),
        isFreeHit: Boolean(match.isFreeHit),
        target: match.target,
        required: buildRequiredInfo(match),
        innings1Summary: match.innings1Summary,
        result: match.result,
        lastSeq: match.lastSeq,
        startedAt: match.startedAt,
        completedAt: match.completedAt,
        updatedAt: match.updatedAt,
        currentPlayers: {
          striker: currentBatter,
          nonStriker,
          bowler: currentBowler,
        },
      },
      inningsStats: formatInningsStats(activeStats),
      previousInningsStats: formatInningsStats(innings1Stats),
      recentBalls: recentBallsDesc.map(formatBall),
      simulator: {
        ...(matchId === env.DEMO_MATCH_ID
          ? demoSimulator.getStatus()
          : { matchId, running: false, intervalMs: env.SIMULATION_INTERVAL_MS }),
        totalStoredBalls,
      },
      lastSeq: match.lastSeq,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/matches/:id/balls?since=seq
 * Mandatory replay endpoint returning EVERY persisted ball with `seq > since`
 * in strictly ascending sequence order. Never silently truncates history.
 *
 * Scalability note: unbounded replay across very long-running matches can become
 * expensive; future phases should add contract-compatible archival/streaming.
 */
export async function getMatchBalls(req, res, next) {
  try {
    const matchId = req.params.id;
    const sinceResult = parseSinceParam(req.query.since);

    if (!sinceResult.ok) {
      return res.status(400).json({
        error: 'Bad Request',
        message: sinceResult.message,
      });
    }

    const matchExists = await Match.exists({ matchId });
    if (!matchExists) {
      return res.status(404).json({
        error: 'Not Found',
        message: `Match "${matchId}" not found`,
      });
    }

    const balls = await Ball.find({
      matchId,
      seq: { $gt: sinceResult.value },
    })
      .sort({ seq: 1 })
      .lean();

    return res.status(200).json({
      balls: balls.map(formatBall),
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * POST /api/matches/:id/simulate
 * Admin-only endpoint generating exactly one valid simulated delivery through
 * the same serialized scoring & persistence pipeline as the automatic simulator.
 */
export async function simulateMatchBall(req, res, next) {
  try {
    const matchId = req.params.id;
    const matchExists = await Match.exists({ matchId });

    if (!matchExists) {
      return res.status(404).json({
        error: 'Not Found',
        message: `Match "${matchId}" not found`,
      });
    }

    if (matchId !== demoSimulator.matchId) {
      return res.status(404).json({
        error: 'Not Found',
        message: `Simulator is only configured for match "${demoSimulator.matchId}".`,
      });
    }

    const result = await demoSimulator.stepOnce();

    return res.status(201).json({
      ball: result.ball,
      match: formatMatchSummary(result.match),
    });
  } catch (error) {
    return next(error);
  }
}
