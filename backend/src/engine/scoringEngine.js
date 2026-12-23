import { generateDeterministicCommentary } from './commentary.js';
import {
  BALLS_PER_OVER,
  DELIVERY_WEIGHTS,
  MATCH_FORMAT,
  MAX_LEGAL_BALLS,
  MAX_LEGAL_BALLS_PER_BOWLER,
  MAX_OVERS,
  MAX_WICKETS,
  WICKET_TYPE_WEIGHTS,
} from './constants.js';
import { pickWeighted } from './rng.js';
import { cloneDemoTeams } from './rosters.js';

/**
 * Formats cricket overs using pure integer division and modulo (never floating-point math).
 * Example: 17 legal balls -> "2.5"
 *
 * @param {number} legalBalls
 * @returns {string}
 */
export function formatOvers(legalBalls) {
  const safeBalls = Math.max(0, Math.trunc(legalBalls));
  const completedOvers = Math.floor(safeBalls / BALLS_PER_OVER);
  const remainingBalls = safeBalls % BALLS_PER_OVER;
  return `${completedOvers}.${remainingBalls}`;
}

/**
 * Calculates unrounded run rate (`runs * 6 / legalBalls`).
 * Round only for UI/API display.
 */
export function calculateRunRate(totalRuns, legalBalls) {
  return legalBalls > 0 ? (totalRuns * BALLS_PER_OVER) / legalBalls : 0;
}

/**
 * Calculates unrounded required run rate for a chase.
 */
export function calculateRequiredRunRate(runsRequired, ballsRemaining) {
  if (runsRequired <= 0) return 0;
  return ballsRemaining > 0 ? (runsRequired * BALLS_PER_OVER) / ballsRemaining : null;
}

/**
 * Rounds a number to 2 decimals strictly for display.
 */
export function roundDisplay(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

function getTeamByName(teams, teamName) {
  if (teams.teamA.name === teamName) return teams.teamA;
  if (teams.teamB.name === teamName) return teams.teamB;
  throw new Error(`Unknown team: ${teamName}`);
}

/**
 * Picks an eligible bowler who:
 * 1. Did not bowl the immediately preceding over.
 * 2. Has not reached the T20 cap of 4 overs (24 legal balls).
 * Prefers designated bowlers (`canBowl: true`) while keeping a safe fallback.
 */
export function pickNextBowler({ bowlingStats, lastOverBowler, rng = Math.random }) {
  const eligibleBowlers = bowlingStats.filter(
    (b) => b.canBowl && b.name !== lastOverBowler && b.legalBalls < MAX_LEGAL_BALLS_PER_BOWLER
  );

  const pool =
    eligibleBowlers.length > 0
      ? eligibleBowlers
      : bowlingStats.filter(
          (b) => b.name !== lastOverBowler && b.legalBalls < MAX_LEGAL_BALLS_PER_BOWLER
        );

  if (pool.length === 0) {
    throw new Error('No eligible bowler available under T20 4-over limit');
  }

  // Prefer bowlers with fewer overs bowled to spread the bowling workload realistically.
  const sorted = [...pool].sort((a, b) => a.legalBalls - b.legalBalls);
  const topCandidates = sorted.slice(0, Math.min(3, sorted.length));
  const index = Math.floor(rng() * topCandidates.length);
  return topCandidates[index].name;
}

/**
 * Builds a fresh bounded InningsStats object for an innings.
 */
export function createInitialInningsStats({
  matchId,
  matchCycle,
  innings,
  battingTeamObj,
  bowlingTeamObj,
}) {
  const batting = battingTeamObj.players.map((player, index) => ({
    name: player.name,
    order: index,
    status: index < 2 ? 'not-out' : 'yet-to-bat',
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    strikeRate: 0,
    dismissal: '',
  }));

  const bowling = bowlingTeamObj.players.map((player, index) => ({
    name: player.name,
    order: index,
    canBowl: Boolean(player.canBowl),
    legalBalls: 0,
    overs: '0.0',
    maidens: 0,
    runsConceded: 0,
    wickets: 0,
    wides: 0,
    noBalls: 0,
    economy: 0,
  }));

  return {
    matchId,
    matchCycle,
    innings,
    battingTeam: battingTeamObj.name,
    bowlingTeam: bowlingTeamObj.name,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, total: 0 },
    batting,
    bowling,
    fallOfWickets: [],
    partnership: {
      runs: 0,
      balls: 0,
      batter1: battingTeamObj.players[0].name,
      batter2: battingTeamObj.players[1].name,
    },
    currentOverBowlerRuns: 0,
    status: 'in-progress',
  };
}

/**
 * Creates a fresh Match state and corresponding innings 1 stats for a new cycle.
 */
export function createInitialMatchCycle({
  matchId = 'demo',
  matchCycle = 1,
  lastSeq = 0,
  teams = cloneDemoTeams(),
  startedAt = new Date(),
  rng = Math.random,
}) {
  // Odd cycles: Team A bats first; even cycles: Team B bats first for variety.
  const teamABatsFirst = matchCycle % 2 === 1;
  const battingTeamObj = teamABatsFirst ? teams.teamA : teams.teamB;
  const bowlingTeamObj = teamABatsFirst ? teams.teamB : teams.teamA;

  const inningsStats = createInitialInningsStats({
    matchId,
    matchCycle,
    innings: 1,
    battingTeamObj,
    bowlingTeamObj,
  });

  const openingBowler = pickNextBowler({
    bowlingStats: inningsStats.bowling,
    lastOverBowler: null,
    rng,
  });

  const matchState = {
    matchId,
    matchCycle,
    title: `${teams.teamA.name} vs ${teams.teamB.name}`,
    format: MATCH_FORMAT,
    isSimulated: true,
    maxOvers: MAX_OVERS,
    maxWickets: MAX_WICKETS,
    maxLegalBalls: MAX_LEGAL_BALLS,
    teams,
    status: 'live',
    currentInnings: 1,
    currentBattingTeam: battingTeamObj.name,
    currentBowlingTeam: bowlingTeamObj.name,
    currentScore: 0,
    wickets: 0,
    legalBalls: 0,
    currentOver: '0.0',
    striker: battingTeamObj.players[0].name,
    nonStriker: battingTeamObj.players[1].name,
    currentBowler: openingBowler,
    lastOverBowler: null,
    nextBatterIndex: 2,
    isFreeHit: false,
    target: null,
    innings1Summary: null,
    result: null,
    lastSeq,
    startedAt,
    completedAt: null,
  };

  return { matchState, inningsStats };
}

/**
 * Generates a realistic, cricket-valid delivery outcome using weighted probabilities.
 * Automatically respects free-hit dismissal restrictions.
 *
 * @param {{ isFreeHit?: boolean, rng?: () => number }} options
 */
export function generateOutcome({ isFreeHit = false, rng = Math.random } = {}) {
  const choice = pickWeighted(DELIVERY_WEIGHTS, rng).kind;

  switch (choice) {
    case 'dot':
      return {
        runsOffBat: 0,
        extras: 0,
        extrasType: 'none',
        runningRuns: 0,
        isWicket: false,
        wicketType: 'none',
      };
    case 'single':
      return {
        runsOffBat: 1,
        extras: 0,
        extrasType: 'none',
        runningRuns: 1,
        isWicket: false,
        wicketType: 'none',
      };
    case 'double':
      return {
        runsOffBat: 2,
        extras: 0,
        extrasType: 'none',
        runningRuns: 2,
        isWicket: false,
        wicketType: 'none',
      };
    case 'triple':
      return {
        runsOffBat: 3,
        extras: 0,
        extrasType: 'none',
        runningRuns: 3,
        isWicket: false,
        wicketType: 'none',
      };
    case 'four':
      return {
        runsOffBat: 4,
        extras: 0,
        extrasType: 'none',
        runningRuns: 0,
        isWicket: false,
        wicketType: 'none',
      };
    case 'six':
      return {
        runsOffBat: 6,
        extras: 0,
        extrasType: 'none',
        runningRuns: 0,
        isWicket: false,
        wicketType: 'none',
      };
    case 'wide': {
      const extraRun = rng() < 0.08 ? 1 : 0; // rare wide + 1 run
      return {
        runsOffBat: 0,
        extras: 1 + extraRun,
        extrasType: 'wide',
        runningRuns: extraRun,
        isWicket: false,
        wicketType: 'none',
      };
    }
    case 'no-ball': {
      const roll = rng();
      const batRuns = roll < 0.45 ? 0 : roll < 0.72 ? 1 : roll < 0.85 ? 4 : roll < 0.94 ? 2 : 6;
      return {
        runsOffBat: batRuns,
        extras: 1,
        extrasType: 'no-ball',
        runningRuns: batRuns === 4 || batRuns === 6 ? 0 : batRuns,
        isWicket: false,
        wicketType: 'none',
      };
    }
    case 'bye': {
      const runs = rng() < 0.72 ? 1 : rng() < 0.92 ? 2 : 4;
      return {
        runsOffBat: 0,
        extras: runs,
        extrasType: 'bye',
        runningRuns: runs === 4 ? 0 : runs,
        isWicket: false,
        wicketType: 'none',
      };
    }
    case 'leg-bye': {
      const runs = rng() < 0.78 ? 1 : rng() < 0.94 ? 2 : 4;
      return {
        runsOffBat: 0,
        extras: runs,
        extrasType: 'leg-bye',
        runningRuns: runs === 4 ? 0 : runs,
        isWicket: false,
        wicketType: 'none',
      };
    }
    case 'wicket': {
      // On a free hit, bowled/caught/lbw are invalid — only run-out is legal.
      if (isFreeHit) {
        return rng() < 0.25
          ? {
              runsOffBat: 0,
              extras: 0,
              extrasType: 'none',
              runningRuns: 0,
              isWicket: true,
              wicketType: 'run-out',
              runOutTarget: 'striker',
            }
          : {
              runsOffBat: 0,
              extras: 0,
              extrasType: 'none',
              runningRuns: 0,
              isWicket: false,
              wicketType: 'none',
            };
      }

      const wicketType = pickWeighted(WICKET_TYPE_WEIGHTS, rng).type;
      return {
        runsOffBat: 0,
        extras: 0,
        extrasType: 'none',
        runningRuns: 0,
        isWicket: true,
        wicketType,
        runOutTarget: 'striker',
      };
    }
    default:
      return {
        runsOffBat: 0,
        extras: 0,
        extrasType: 'none',
        runningRuns: 0,
        isWicket: false,
        wicketType: 'none',
      };
  }
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function computeResult(matchState) {
  const chasingTeam = matchState.currentBattingTeam;
  const defendingTeam = matchState.currentBowlingTeam;
  const innings1Score = matchState.target - 1;

  if (matchState.currentScore >= matchState.target) {
    const wicketsLeft = MAX_WICKETS - matchState.wickets;
    const unit = wicketsLeft === 1 ? 'wicket' : 'wickets';
    return {
      winner: chasingTeam,
      margin: `${wicketsLeft} ${unit}`,
      summary: `${chasingTeam} won by ${wicketsLeft} ${unit}`,
      isTie: false,
    };
  }

  if (matchState.currentScore === innings1Score) {
    return {
      winner: null,
      margin: 'Match Tied',
      summary: `Match tied (${innings1Score} each)`,
      isTie: true,
    };
  }

  const runMargin = innings1Score - matchState.currentScore;
  const unit = runMargin === 1 ? 'run' : 'runs';
  return {
    winner: defendingTeam,
    margin: `${runMargin} ${unit}`,
    summary: `${defendingTeam} won by ${runMargin} ${unit}`,
    isTie: false,
  };
}

/**
 * Pure state-transition function that validates and applies a single cricket delivery.
 * Throws if an invalid dismissal (e.g., bowled on a no-ball or free hit) is supplied.
 */
export function applyDelivery({
  matchState: inputMatch,
  inningsStats: inputStats,
  outcome,
  seq,
  timestamp = new Date(),
  rng = Math.random,
}) {
  if (!Number.isSafeInteger(seq) || seq <= inputMatch.lastSeq) {
    throw new Error(`Invalid seq ${seq}: must be a safe integer greater than ${inputMatch.lastSeq}`);
  }

  if (inputMatch.status !== 'live') {
    throw new Error('Cannot apply delivery to a completed match; start a new cycle first.');
  }

  const matchState = deepClone(inputMatch);
  const inningsStats = deepClone(inputStats);

  const extrasType = outcome.extrasType ?? 'none';
  const runsOffBat = Math.max(0, Math.trunc(outcome.runsOffBat ?? 0));
  const extras = Math.max(0, Math.trunc(outcome.extras ?? 0));
  const totalRuns = runsOffBat + extras;
  const isWide = extrasType === 'wide';
  const isNoBall = extrasType === 'no-ball';
  const isBye = extrasType === 'bye';
  const isLegBye = extrasType === 'leg-bye';
  const isLegal = !isWide && !isNoBall;
  const isWicket = Boolean(outcome.isWicket);
  const wicketType = isWicket ? outcome.wicketType : 'none';
  const wasFreeHit = Boolean(matchState.isFreeHit);

  // Enforce valid cricket dismissal constraints.
  if (isWicket) {
    if (!['bowled', 'caught', 'lbw', 'run-out'].includes(wicketType)) {
      throw new Error(`Unsupported wicket type: ${wicketType}`);
    }
    if ((isNoBall || wasFreeHit) && wicketType !== 'run-out') {
      throw new Error(`Invalid dismissal (${wicketType}) on a ${isNoBall ? 'no-ball' : 'free hit'}`);
    }
    if (isWide && wicketType !== 'run-out') {
      throw new Error(`Invalid dismissal (${wicketType}) on a wide delivery`);
    }
  }

  // Completed running runs (excludes boundary shots and penalty wide/no-ball runs).
  const runningRuns =
    outcome.runningRuns !== undefined
      ? Math.max(0, Math.trunc(outcome.runningRuns))
      : isWide
        ? Math.max(0, extras - 1)
        : isNoBall
          ? runsOffBat === 4 || runsOffBat === 6
            ? 0
            : runsOffBat
          : isBye || isLegBye
            ? extras === 4
              ? 0
              : extras
            : runsOffBat === 4 || runsOffBat === 6
              ? 0
              : runsOffBat;

  // Determine integer over and ball position before advancing past end-of-over.
  const preLegalBalls = matchState.legalBalls;
  const overIndex = Math.floor(preLegalBalls / BALLS_PER_OVER);
  const ballNumber = isLegal
    ? (preLegalBalls % BALLS_PER_OVER) + 1
    : (preLegalBalls % BALLS_PER_OVER) + 1;

  const newLegalBalls = preLegalBalls + (isLegal ? 1 : 0);
  const newScore = matchState.currentScore + totalRuns;
  const newWickets = matchState.wickets + (isWicket ? 1 : 0);

  const bowlerCreditedWicket = isWicket && wicketType !== 'run-out';
  const dismissedPlayer = isWicket
    ? outcome.runOutTarget === 'non-striker' && wicketType === 'run-out'
      ? matchState.nonStriker
      : matchState.striker
    : null;

  const displayOver = isLegal
    ? formatOvers(newLegalBalls)
    : `${overIndex}.${preLegalBalls % BALLS_PER_OVER}`;

  const strikerName = matchState.striker;
  const nonStrikerName = matchState.nonStriker;
  const bowlerName = matchState.currentBowler;

  // --- Update batter stats ---
  const strikerStat = inningsStats.batting.find((b) => b.name === strikerName);
  if (!strikerStat) throw new Error(`Striker not found in scorecard: ${strikerName}`);
  strikerStat.status = 'not-out';
  strikerStat.runs += runsOffBat;
  if (!isWide) {
    strikerStat.balls += 1;
  }
  if (runsOffBat === 4) strikerStat.fours += 1;
  if (runsOffBat === 6) strikerStat.sixes += 1;
  strikerStat.strikeRate = strikerStat.balls > 0 ? (strikerStat.runs * 100) / strikerStat.balls : 0;

  // --- Update bowler stats ---
  const bowlerStat = inningsStats.bowling.find((b) => b.name === bowlerName);
  if (!bowlerStat) throw new Error(`Bowler not found in scorecard: ${bowlerName}`);
  // Byes and leg-byes are NOT charged to the bowler.
  const bowlerConcededRuns = isBye || isLegBye ? 0 : totalRuns;
  bowlerStat.runsConceded += bowlerConcededRuns;
  if (isLegal) {
    bowlerStat.legalBalls += 1;
    bowlerStat.overs = formatOvers(bowlerStat.legalBalls);
  }
  if (isWide) bowlerStat.wides += 1;
  if (isNoBall) bowlerStat.noBalls += 1;
  if (bowlerCreditedWicket) bowlerStat.wickets += 1;
  bowlerStat.economy =
    bowlerStat.legalBalls > 0 ? (bowlerStat.runsConceded * 6) / bowlerStat.legalBalls : 0;

  inningsStats.currentOverBowlerRuns += bowlerConcededRuns;

  // --- Update extras breakdown ---
  if (isWide) inningsStats.extras.wides += extras;
  if (isNoBall) inningsStats.extras.noBalls += extras;
  if (isBye) inningsStats.extras.byes += extras;
  if (isLegBye) inningsStats.extras.legByes += extras;
  inningsStats.extras.total += extras;

  // --- Update innings totals & partnership ---
  inningsStats.runs = newScore;
  inningsStats.wickets = newWickets;
  inningsStats.legalBalls = newLegalBalls;
  inningsStats.overs = formatOvers(newLegalBalls);
  inningsStats.runRate = calculateRunRate(newScore, newLegalBalls);
  inningsStats.partnership.runs += totalRuns;
  if (isLegal) {
    inningsStats.partnership.balls += 1;
  }

  // --- Build immutable ball event ---
  const ballBase = {
    matchId: matchState.matchId,
    matchCycle: matchState.matchCycle,
    seq,
    innings: matchState.currentInnings,
    over: overIndex,
    ballNumber,
    displayOver,
    batter: strikerName,
    nonStriker: nonStrikerName,
    bowler: bowlerName,
    runsOffBat,
    extras,
    extrasType,
    totalRuns,
    isLegal,
    isFreeHit: wasFreeHit,
    isWicket,
    wicketType,
    dismissedPlayer,
    bowlerCreditedWicket,
    cumulativeRuns: newScore,
    cumulativeWickets: newWickets,
    cumulativeLegalBalls: newLegalBalls,
    runRate: inningsStats.runRate,
    timestamp,
    commentaryStatus: 'pending',
  };

  const ball = {
    ...ballBase,
    commentary: generateDeterministicCommentary(ballBase),
  };

  // --- Update match snapshot ---
  matchState.currentScore = newScore;
  matchState.wickets = newWickets;
  matchState.legalBalls = newLegalBalls;
  matchState.currentOver = formatOvers(newLegalBalls);
  matchState.lastSeq = seq;

  // Free-hit state transition:
  // - No-ball activates free hit for the next delivery.
  // - Wide carries an active free hit forward.
  // - Any legal delivery consumes/clears the free hit.
  if (isNoBall) {
    matchState.isFreeHit = true;
  } else if (isLegal) {
    matchState.isFreeHit = false;
  }

  // --- Strike rotation on odd completed running runs (before wicket replacement) ---
  if (runningRuns % 2 === 1) {
    const temp = matchState.striker;
    matchState.striker = matchState.nonStriker;
    matchState.nonStriker = temp;
  }

  // --- Handle dismissal & fall of wickets ---
  const battingTeamObj = getTeamByName(matchState.teams, matchState.currentBattingTeam);

  if (isWicket) {
    const dismissedStat = inningsStats.batting.find((b) => b.name === dismissedPlayer);
    if (dismissedStat) {
      dismissedStat.status = 'out';
      dismissedStat.dismissal =
        wicketType === 'bowled'
          ? `b ${bowlerName}`
          : wicketType === 'caught'
            ? `caught b ${bowlerName}`
            : wicketType === 'lbw'
              ? `lbw b ${bowlerName}`
              : 'run out';
    }

    inningsStats.fallOfWickets.push({
      wicketNumber: newWickets,
      batter: dismissedPlayer,
      runs: newScore,
      legalBalls: newLegalBalls,
      overs: formatOvers(newLegalBalls),
      wicketType,
    });

    if (newWickets < MAX_WICKETS && matchState.nextBatterIndex < battingTeamObj.players.length) {
      const nextBatter = battingTeamObj.players[matchState.nextBatterIndex].name;
      matchState.nextBatterIndex += 1;

      const nextBatterStat = inningsStats.batting.find((b) => b.name === nextBatter);
      if (nextBatterStat) nextBatterStat.status = 'not-out';

      if (matchState.striker === dismissedPlayer) {
        matchState.striker = nextBatter;
      } else {
        matchState.nonStriker = nextBatter;
      }

      inningsStats.partnership = {
        runs: 0,
        balls: 0,
        batter1: matchState.striker,
        batter2: matchState.nonStriker,
      };
    }
  }

  // --- Check innings completion ---
  const chaseReached =
    matchState.currentInnings === 2 &&
    matchState.target !== null &&
    newScore >= matchState.target;
  const inningsCompleted =
    newWickets >= MAX_WICKETS || newLegalBalls >= MAX_LEGAL_BALLS || chaseReached;

  // --- Check over completion ---
  const overCompleted = isLegal && newLegalBalls > 0 && newLegalBalls % BALLS_PER_OVER === 0;
  if (overCompleted) {
    if (inningsStats.currentOverBowlerRuns === 0) {
      bowlerStat.maidens += 1;
    }
    inningsStats.currentOverBowlerRuns = 0;

    if (!inningsCompleted) {
      // Rotate strike at the end of every completed over.
      const temp = matchState.striker;
      matchState.striker = matchState.nonStriker;
      matchState.nonStriker = temp;

      matchState.lastOverBowler = bowlerName;
      matchState.currentBowler = pickNextBowler({
        bowlingStats: inningsStats.bowling,
        lastOverBowler: bowlerName,
        rng,
      });
    }
  }

  const events = {
    overCompleted,
    completedOver: overCompleted ? overIndex : null,
    inningsCompleted,
    matchCompleted: false,
    nextInningsStarted: false,
    result: null,
    innings1Summary: null,
  };

  let nextInningsStats = null;

  if (inningsCompleted) {
    inningsStats.status = 'completed';

    if (matchState.currentInnings === 1) {
      const summary = {
        battingTeam: matchState.currentBattingTeam,
        bowlingTeam: matchState.currentBowlingTeam,
        runs: newScore,
        wickets: newWickets,
        legalBalls: newLegalBalls,
        overs: formatOvers(newLegalBalls),
        runRate: calculateRunRate(newScore, newLegalBalls),
      };

      events.innings1Summary = summary;
      events.nextInningsStarted = true;

      // Transition immediately to innings 2 while preserving `lastSeq`.
      const nextBattingObj = getTeamByName(matchState.teams, matchState.currentBowlingTeam);
      const nextBowlingObj = getTeamByName(matchState.teams, matchState.currentBattingTeam);

      nextInningsStats = createInitialInningsStats({
        matchId: matchState.matchId,
        matchCycle: matchState.matchCycle,
        innings: 2,
        battingTeamObj: nextBattingObj,
        bowlingTeamObj: nextBowlingObj,
      });

      const openingBowler = pickNextBowler({
        bowlingStats: nextInningsStats.bowling,
        lastOverBowler: null,
        rng,
      });

      matchState.innings1Summary = summary;
      matchState.target = newScore + 1;
      matchState.currentInnings = 2;
      matchState.currentBattingTeam = nextBattingObj.name;
      matchState.currentBowlingTeam = nextBowlingObj.name;
      matchState.currentScore = 0;
      matchState.wickets = 0;
      matchState.legalBalls = 0;
      matchState.currentOver = '0.0';
      matchState.striker = nextBattingObj.players[0].name;
      matchState.nonStriker = nextBattingObj.players[1].name;
      matchState.currentBowler = openingBowler;
      matchState.lastOverBowler = null;
      matchState.nextBatterIndex = 2;
      matchState.isFreeHit = false;
    } else {
      const result = computeResult(matchState);
      matchState.status = 'completed';
      matchState.result = result;
      matchState.completedAt = timestamp;
      events.matchCompleted = true;
      events.result = result;
    }
  }

  return {
    ball,
    nextMatchState: matchState,
    updatedInningsStats: inningsStats,
    nextInningsStats,
    events,
  };
}

/**
 * Reconstructs total runs, wickets, legal balls, overs, and run rate purely
 * from a stored array of balls for consistency verification tests.
 */
export function replayScoreFromBalls(balls) {
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;

  for (const ball of balls) {
    runs += ball.totalRuns;
    if (ball.isWicket) wickets += 1;
    if (ball.isLegal) legalBalls += 1;
  }

  return {
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
  };
}
