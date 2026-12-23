import { MAX_LEGAL_BALLS } from '../engine/constants.js';
import {
  calculateRequiredRunRate,
  calculateRunRate,
  roundDisplay,
} from '../engine/scoringEngine.js';

/**
 * Builds the chase requirement summary during innings 2 (or null in innings 1).
 */
export function buildRequiredInfo(match) {
  if (match.currentInnings !== 2 || match.target === null || match.target === undefined) {
    return null;
  }

  const runsRequired = Math.max(0, match.target - match.currentScore);
  const ballsRemaining = Math.max(0, (match.maxLegalBalls ?? MAX_LEGAL_BALLS) - match.legalBalls);
  const requiredRunRate = calculateRequiredRunRate(runsRequired, ballsRemaining);

  return {
    runsRequired,
    ballsRemaining,
    requiredRunRate: roundDisplay(requiredRunRate),
  };
}

/**
 * Formats a compact scoreboard object used in list APIs and event payloads.
 */
export function formatScoreboard(match) {
  const runRate = calculateRunRate(match.currentScore, match.legalBalls);
  return {
    runs: match.currentScore,
    wickets: match.wickets,
    overs: match.currentOver,
    legalBalls: match.legalBalls,
    runRate: roundDisplay(runRate),
  };
}

/**
 * Formats a Match document for the mandatory GET /api/matches list endpoint.
 */
export function formatMatchSummary(match) {
  return {
    id: match.matchId,
    matchId: match.matchId,
    matchCycle: match.matchCycle,
    title: match.title,
    format: match.format,
    status: match.status,
    isSimulated: match.isSimulated,
    innings: match.currentInnings,
    battingTeam: match.currentBattingTeam,
    bowlingTeam: match.currentBowlingTeam,
    teams: {
      teamA: {
        name: match.teams.teamA.name,
        shortName: match.teams.teamA.shortName,
        code: match.teams.teamA.code,
      },
      teamB: {
        name: match.teams.teamB.name,
        shortName: match.teams.teamB.shortName,
        code: match.teams.teamB.code,
      },
    },
    score: formatScoreboard(match),
    target: match.target,
    required: buildRequiredInfo(match),
    result: match.result,
    lastSeq: match.lastSeq,
    updatedAt: match.updatedAt,
  };
}

/**
 * Formats an immutable Ball document cleanly for API and replay responses.
 */
export function formatBall(ball) {
  return {
    matchId: ball.matchId,
    matchCycle: ball.matchCycle,
    seq: ball.seq,
    innings: ball.innings,
    over: ball.over,
    ballNumber: ball.ballNumber,
    displayOver: ball.displayOver,
    batter: ball.batter,
    nonStriker: ball.nonStriker,
    bowler: ball.bowler,
    runsOffBat: ball.runsOffBat,
    extras: ball.extras,
    extrasType: ball.extrasType,
    totalRuns: ball.totalRuns,
    isLegal: ball.isLegal,
    isFreeHit: Boolean(ball.isFreeHit),
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedPlayer: ball.dismissedPlayer,
    bowlerCreditedWicket: Boolean(ball.bowlerCreditedWicket),
    cumulativeRuns: ball.cumulativeRuns,
    cumulativeWickets: ball.cumulativeWickets,
    cumulativeLegalBalls: ball.cumulativeLegalBalls,
    runRate: roundDisplay(ball.runRate),
    timestamp: ball.timestamp,
    commentaryStatus: ball.commentaryStatus,
    commentarySource: ball.commentarySource ?? 'deterministic',
    fallbackCommentary: ball.fallbackCommentary ?? ball.commentary,
    commentary: ball.commentary,
  };
}

/**
 * Formats an InningsStats document with display-rounded rates.
 */
export function formatInningsStats(stats) {
  if (!stats) return null;

  return {
    matchCycle: stats.matchCycle,
    innings: stats.innings,
    battingTeam: stats.battingTeam,
    bowlingTeam: stats.bowlingTeam,
    runs: stats.runs,
    wickets: stats.wickets,
    legalBalls: stats.legalBalls,
    overs: stats.overs,
    runRate: roundDisplay(stats.runRate),
    extras: stats.extras,
    status: stats.status,
    partnership: stats.partnership,
    fallOfWickets: stats.fallOfWickets,
    batting: stats.batting.map((b) => ({
      name: b.name,
      order: b.order,
      status: b.status,
      runs: b.runs,
      balls: b.balls,
      fours: b.fours,
      sixes: b.sixes,
      strikeRate: roundDisplay(b.strikeRate),
      dismissal: b.dismissal,
    })),
    bowling: stats.bowling.map((b) => ({
      name: b.name,
      order: b.order,
      legalBalls: b.legalBalls,
      overs: b.overs,
      maidens: b.maidens,
      runsConceded: b.runsConceded,
      wickets: b.wickets,
      wides: b.wides,
      noBalls: b.noBalls,
      economy: roundDisplay(b.economy),
    })),
  };
}
