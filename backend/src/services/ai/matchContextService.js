import { MAX_LEGAL_BALLS } from '../../engine/constants.js';
import {
  calculateRequiredRunRate,
  calculateRunRate,
  formatOvers,
  roundDisplay,
} from '../../engine/scoringEngine.js';
import Ball from '../../models/Ball.js';
import InningsStats from '../../models/InningsStats.js';
import InningsSummary from '../../models/InningsSummary.js';
import Match from '../../models/Match.js';
import { getLeaderboard } from '../predictionService.js';

/**
 * Structured RAG retrieval service backed strictly by authoritative MongoDB collections.
 * Captures a consistent `(matchCycle, innings, asOfSeq)` snapshot for every answer.
 * Never includes private user profiles, chat messages, tokens, or secrets.
 */
export async function buildGroundedMatchContext(matchId) {
  const match = await Match.findOne({ matchId }).lean();
  if (!match) {
    const err = new Error(`Match "${matchId}" not found`);
    err.statusCode = 404;
    err.name = 'Not Found';
    throw err;
  }

  const asOfSeq = match.lastSeq ?? 0;
  const matchCycle = match.matchCycle;
  const innings = match.currentInnings;

  const [cycleBalls, activeStats, innings1Stats, innings1Summary, lbData] = await Promise.all([
    Ball.find({
      matchId,
      matchCycle,
      seq: { $lte: asOfSeq },
    })
      .sort({ seq: 1 })
      .lean(),
    InningsStats.findOne({ matchId, matchCycle, innings }).lean(),
    innings === 2
      ? InningsStats.findOne({ matchId, matchCycle, innings: 1 }).lean()
      : Promise.resolve(null),
    InningsSummary.findOne({ matchId, matchCycle, innings: 1 }).lean(),
    getLeaderboard({ matchId, matchCycle, scope: 'cycle', page: 1, limit: 3 }),
  ]);

  const currentInningsBalls = cycleBalls.filter((b) => b.innings === innings);
  const innings1Balls = cycleBalls.filter((b) => b.innings === 1);

  // Deterministic derived stats strictly from committed ball events up to `asOfSeq`.
  const totalRuns = currentInningsBalls.reduce((s, b) => s + b.totalRuns, 0);
  const wickets = currentInningsBalls.filter((b) => b.isWicket).length;
  const legalBalls = currentInningsBalls.filter((b) => b.isLegal).length;
  const overs = formatOvers(legalBalls);
  const runRate = roundDisplay(calculateRunRate(totalRuns, legalBalls));

  const sixes = currentInningsBalls.filter((b) => b.runsOffBat === 6).length;
  const fours = currentInningsBalls.filter((b) => b.runsOffBat === 4).length;
  const totalBoundaries = fours + sixes;
  const extrasTotal = currentInningsBalls.reduce((s, b) => s + b.extras, 0);

  // Match-wide (both innings in current cycle) batting & bowling leaders computed deterministically.
  const batterTotals = new Map();
  const bowlerTotals = new Map();

  for (const ball of cycleBalls) {
    const bat = batterTotals.get(ball.batter) || { name: ball.batter, runs: 0, balls: 0, fours: 0, sixes: 0 };
    bat.runs += ball.runsOffBat;
    if (ball.extrasType !== 'wide') bat.balls += 1;
    if (ball.runsOffBat === 4) bat.fours += 1;
    if (ball.runsOffBat === 6) bat.sixes += 1;
    batterTotals.set(ball.batter, bat);

    const bowl = bowlerTotals.get(ball.bowler) || { name: ball.bowler, wickets: 0, runsConceded: 0, legalBalls: 0 };
    // Exclude byes/leg-byes from bowler runs and exclude run-outs from bowler wickets.
    if (ball.extrasType !== 'bye' && ball.extrasType !== 'leg-bye') {
      bowl.runsConceded += ball.totalRuns;
    }
    if (ball.isLegal) bowl.legalBalls += 1;
    if (ball.bowlerCreditedWicket) bowl.wickets += 1;
    bowlerTotals.set(ball.bowler, bowl);
  }

  const topBatters = Array.from(batterTotals.values()).sort(
    (a, b) => b.runs - a.runs || a.balls - b.balls || a.name.localeCompare(b.name)
  );
  const topBowlers = Array.from(bowlerTotals.values()).sort(
    (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded || a.name.localeCompare(b.name)
  );

  // Last over deliveries
  const latestOverZeroBased =
    currentInningsBalls.length > 0
      ? currentInningsBalls[currentInningsBalls.length - 1].over
      : null;
  const lastOverBalls =
    latestOverZeroBased !== null
      ? currentInningsBalls.filter((b) => b.over === latestOverZeroBased)
      : [];
  const lastOverRuns = lastOverBalls.reduce((s, b) => s + b.totalRuns, 0);
  const lastOverWickets = lastOverBalls.filter((b) => b.isWicket).length;

  // Last 5 deliveries
  const lastFiveBalls = currentInningsBalls.slice(-5).map((b) => ({
    seq: b.seq,
    over: b.displayOver,
    batter: b.batter,
    bowler: b.bowler,
    totalRuns: b.totalRuns,
    extrasType: b.extrasType,
    isWicket: b.isWicket,
    summary: b.commentary,
  }));

  // Last wicket
  const wicketBalls = currentInningsBalls.filter((b) => b.isWicket);
  const lastWicketBall = wicketBalls.length > 0 ? wicketBalls[wicketBalls.length - 1] : null;

  // Chase statistics (innings 2 only)
  const target = innings === 2 ? match.target : null;
  const runsRequired = target !== null ? Math.max(0, target - totalRuns) : null;
  const ballsRemaining =
    target !== null ? Math.max(0, (match.maxLegalBalls ?? MAX_LEGAL_BALLS) - legalBalls) : null;
  const requiredRunRate =
    target !== null ? roundDisplay(calculateRequiredRunRate(runsRequired, ballsRemaining)) : null;

  // First innings summary facts
  const firstInningsFacts = innings1Stats
    ? {
        battingTeam: innings1Stats.battingTeam,
        runs: innings1Stats.runs,
        wickets: innings1Stats.wickets,
        overs: innings1Stats.overs,
        summary: innings1Summary?.summary || null,
      }
    : innings1Balls.length > 0
      ? {
          battingTeam: match.innings1Summary?.battingTeam || match.currentBattingTeam,
          runs: innings1Balls.reduce((s, b) => s + b.totalRuns, 0),
          wickets: innings1Balls.filter((b) => b.isWicket).length,
          overs: formatOvers(innings1Balls.filter((b) => b.isLegal).length),
          summary: innings1Summary?.summary || null,
        }
      : null;

  const currentStrikerStat = activeStats?.batting.find((b) => b.name === match.striker) || null;
  const currentNonStrikerStat = activeStats?.batting.find((b) => b.name === match.nonStriker) || null;
  const currentBowlerStat = activeStats?.bowling.find((b) => b.name === match.currentBowler) || null;

  return {
    matchId,
    matchCycle,
    innings,
    asOfSeq,
    title: match.title,
    status: match.status,
    result: match.result,
    battingTeam: match.currentBattingTeam,
    bowlingTeam: match.currentBowlingTeam,
    evidence: {
      match_snapshot: {
        battingTeam: match.currentBattingTeam,
        bowlingTeam: match.currentBowlingTeam,
        runs: totalRuns,
        wickets,
        overs,
        legalBalls,
        runRate,
        status: match.status,
      },
      current_players: {
        striker: currentStrikerStat
          ? { name: currentStrikerStat.name, runs: currentStrikerStat.runs, balls: currentStrikerStat.balls }
          : { name: match.striker, runs: 0, balls: 0 },
        nonStriker: currentNonStrikerStat
          ? { name: currentNonStrikerStat.name, runs: currentNonStrikerStat.runs, balls: currentNonStrikerStat.balls }
          : { name: match.nonStriker, runs: 0, balls: 0 },
        bowler: currentBowlerStat
          ? {
              name: currentBowlerStat.name,
              wickets: currentBowlerStat.wickets,
              runsConceded: currentBowlerStat.runsConceded,
              overs: currentBowlerStat.overs,
            }
          : { name: match.currentBowler, wickets: 0, runsConceded: 0, overs: '0.0' },
        partnership: activeStats?.partnership || null,
      },
      batting_leaders: topBatters.slice(0, 3),
      bowling_leaders: topBowlers.slice(0, 3),
      boundaries_and_extras: {
        fours,
        sixes,
        totalBoundaries,
        extras: extrasTotal,
        extrasBreakdown: activeStats?.extras || null,
      },
      chase_statistics:
        target !== null
          ? { target, runsRequired, ballsRemaining, requiredRunRate }
          : null,
      last_over:
        latestOverZeroBased !== null
          ? {
              overNumber: latestOverZeroBased + 1,
              runs: lastOverRuns,
              wickets: lastOverWickets,
              deliveries: lastOverBalls.length,
            }
          : null,
      last_wicket: lastWicketBall
        ? {
            batter: lastWicketBall.dismissedPlayer,
            bowler: lastWicketBall.bowler,
            wicketType: lastWicketBall.wicketType,
            over: lastWicketBall.displayOver,
            score: `${lastWicketBall.cumulativeRuns}/${lastWicketBall.cumulativeWickets}`,
          }
        : null,
      last_five_balls: lastFiveBalls,
      first_innings: firstInningsFacts,
      leaderboard: lbData.leaderboard.map((row) => ({
        rank: row.rank,
        name: row.name,
        points: row.points,
        accuracy: row.accuracy,
      })),
    },
  };
}
