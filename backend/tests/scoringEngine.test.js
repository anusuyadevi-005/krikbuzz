import { describe, expect, it } from 'vitest';
import { createSeededRng } from '../src/engine/rng.js';
import {
  applyDelivery,
  calculateRunRate,
  createInitialMatchCycle,
  formatOvers,
  generateOutcome,
  replayScoreFromBalls,
} from '../src/engine/scoringEngine.js';

function makeFreshState(seed = 42, matchCycle = 1, lastSeq = 0) {
  const rng = createSeededRng(seed);
  const { matchState, inningsStats } = createInitialMatchCycle({
    matchId: 'demo',
    matchCycle,
    lastSeq,
    rng,
  });
  return { matchState, inningsStats, rng };
}

function step(state, outcome, seq) {
  const result = applyDelivery({
    matchState: state.matchState,
    inningsStats: state.inningsStats,
    outcome,
    seq: seq ?? state.matchState.lastSeq + 1,
    rng: state.rng,
  });
  state.matchState = result.nextMatchState;
  state.inningsStats = result.nextInningsStats || result.updatedInningsStats;
  return result;
}

describe('Phase 3 — Pure Cricket Scoring Engine', () => {
  it('1. handles a dot ball accurately', () => {
    const state = makeFreshState();
    const { ball } = step(state, { runsOffBat: 0, extras: 0, extrasType: 'none', isWicket: false });

    expect(ball.totalRuns).toBe(0);
    expect(ball.isLegal).toBe(true);
    expect(state.matchState.currentScore).toBe(0);
    expect(state.matchState.legalBalls).toBe(1);
    expect(state.matchState.currentOver).toBe('0.1');
    expect(ball.commentary).toMatch(/Dot ball/i);
  });

  it('2. handles single, double, and triple runs', () => {
    const state = makeFreshState();
    step(state, { runsOffBat: 1, extras: 0, extrasType: 'none' });
    step(state, { runsOffBat: 2, extras: 0, extrasType: 'none' });
    step(state, { runsOffBat: 3, extras: 0, extrasType: 'none' });

    expect(state.matchState.currentScore).toBe(6);
    expect(state.matchState.legalBalls).toBe(3);
    expect(state.matchState.currentOver).toBe('0.3');
  });

  it('3. handles four and six boundaries and updates batter boundary counts', () => {
    const state = makeFreshState();
    const opener = state.matchState.striker;
    step(state, { runsOffBat: 4, extras: 0, extrasType: 'none' });
    step(state, { runsOffBat: 6, extras: 0, extrasType: 'none' });

    const batter = state.inningsStats.batting.find((b) => b.name === opener);
    expect(state.matchState.currentScore).toBe(10);
    expect(batter.runs).toBe(10);
    expect(batter.balls).toBe(2);
    expect(batter.fours).toBe(1);
    expect(batter.sixes).toBe(1);
  });

  it('4. handles a normal wicket and credits the bowler', () => {
    const state = makeFreshState();
    const bowler = state.matchState.currentBowler;
    const { ball } = step(state, {
      runsOffBat: 0,
      extras: 0,
      extrasType: 'none',
      isWicket: true,
      wicketType: 'bowled',
    });

    const bowlerStat = state.inningsStats.bowling.find((b) => b.name === bowler);
    expect(ball.isWicket).toBe(true);
    expect(ball.bowlerCreditedWicket).toBe(true);
    expect(state.matchState.wickets).toBe(1);
    expect(bowlerStat.wickets).toBe(1);
    expect(state.inningsStats.fallOfWickets).toHaveLength(1);
  });

  it('5. wide does not increment legal balls or batter balls faced and rotates strike only on extra runs', () => {
    const state = makeFreshState();
    const opener = state.matchState.striker;
    const bowler = state.matchState.currentBowler;

    // Plain wide (1 penalty run): strike must NOT rotate.
    step(state, { runsOffBat: 0, extras: 1, extrasType: 'wide', runningRuns: 0 });
    expect(state.matchState.currentScore).toBe(1);
    expect(state.matchState.legalBalls).toBe(0);
    expect(state.matchState.striker).toBe(opener);

    const batter = state.inningsStats.batting.find((b) => b.name === opener);
    const bowlerStat = state.inningsStats.bowling.find((b) => b.name === bowler);
    expect(batter.balls).toBe(0);
    expect(bowlerStat.runsConceded).toBe(1);
    expect(bowlerStat.wides).toBe(1);

    // Wide + 1 completed running run: strike MUST rotate.
    step(state, { runsOffBat: 0, extras: 2, extrasType: 'wide', runningRuns: 1 });
    expect(state.matchState.currentScore).toBe(3);
    expect(state.matchState.legalBalls).toBe(0);
    expect(state.matchState.striker).not.toBe(opener);
  });

  it('6. no-ball does not increment legal balls, credits bat runs, and enables free hit', () => {
    const state = makeFreshState();
    const opener = state.matchState.striker;
    const bowler = state.matchState.currentBowler;

    // No-ball + 4 off bat: penalty run + 4 = 5 total, batter gets 4, strike unchanged.
    step(state, { runsOffBat: 4, extras: 1, extrasType: 'no-ball', runningRuns: 0 });

    const batter = state.inningsStats.batting.find((b) => b.name === opener);
    const bowlerStat = state.inningsStats.bowling.find((b) => b.name === bowler);
    expect(state.matchState.currentScore).toBe(5);
    expect(state.matchState.legalBalls).toBe(0);
    expect(state.matchState.isFreeHit).toBe(true);
    expect(state.matchState.striker).toBe(opener);
    expect(batter.runs).toBe(4);
    expect(batter.fours).toBe(1);
    expect(bowlerStat.runsConceded).toBe(5);
    expect(bowlerStat.noBalls).toBe(1);
  });

  it('7. bye and leg-bye count as legal balls and are excluded from bowler conceded runs', () => {
    const state = makeFreshState();
    const bowler = state.matchState.currentBowler;
    const opener = state.matchState.striker;

    step(state, { runsOffBat: 0, extras: 2, extrasType: 'bye', runningRuns: 2 });
    step(state, { runsOffBat: 0, extras: 1, extrasType: 'leg-bye', runningRuns: 1 });

    const bowlerStat = state.inningsStats.bowling.find((b) => b.name === bowler);
    const openerStat = state.inningsStats.batting.find((b) => b.name === opener);
    expect(state.matchState.currentScore).toBe(3);
    expect(state.matchState.legalBalls).toBe(2);
    expect(bowlerStat.runsConceded).toBe(0);
    expect(openerStat.runs).toBe(0);
    expect(state.inningsStats.extras).toEqual({
      wides: 0,
      noBalls: 0,
      byes: 2,
      legByes: 1,
      total: 3,
    });
  });

  it('8. completes an over after 6 legal balls (ignoring illegal deliveries) and awards a maiden', () => {
    const state = makeFreshState();
    const openingBowler = state.matchState.currentBowler;

    // 5 legal dots + 1 wide + 1 bye (excluded from bowler runs -> still a maiden!)
    for (let i = 0; i < 5; i += 1) {
      step(state, { runsOffBat: 0, extras: 0, extrasType: 'none' });
    }
    step(state, { runsOffBat: 0, extras: 0, extrasType: 'none' });
    expect(state.matchState.legalBalls).toBe(6);
    expect(state.matchState.currentOver).toBe('1.0');
    expect(state.matchState.currentBowler).not.toBe(openingBowler);

    const bowlerStat = state.inningsStats.bowling.find((b) => b.name === openingBowler);
    expect(bowlerStat.maidens).toBe(1);
    expect(bowlerStat.overs).toBe('1.0');
  });

  it('9. formats overs strictly using integer math', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(17)).toBe('2.5');
    expect(formatOvers(120)).toBe('20.0');
  });

  it('10. calculates run rate accurately', () => {
    expect(calculateRunRate(0, 0)).toBe(0);
    expect(calculateRunRate(60, 30)).toBe(12);
    expect(calculateRunRate(45, 33)).toBeCloseTo((45 * 6) / 33, 10);
  });

  it('11. rotates strike on odd running runs and at the end of every over', () => {
    const state = makeFreshState();
    const p1 = state.matchState.striker;
    const p2 = state.matchState.nonStriker;

    step(state, { runsOffBat: 1, extras: 0, extrasType: 'none', runningRuns: 1 });
    expect(state.matchState.striker).toBe(p2);
    expect(state.matchState.nonStriker).toBe(p1);

    // 5 more dots finish the over -> strike rotates back to p1.
    for (let i = 0; i < 5; i += 1) {
      step(state, { runsOffBat: 0, extras: 0, extrasType: 'none' });
    }
    expect(state.matchState.striker).toBe(p1);
    expect(state.matchState.nonStriker).toBe(p2);
  });

  it('12. replaces the dismissed batter cleanly and does not credit run-out to the bowler', () => {
    const state = makeFreshState();
    const dismissed = state.matchState.striker;
    const bowler = state.matchState.currentBowler;
    const expectedNextBatter = state.matchState.teams.teamA.players[2].name;

    const { ball } = step(state, {
      runsOffBat: 0,
      extras: 0,
      extrasType: 'none',
      isWicket: true,
      wicketType: 'run-out',
    });

    const bowlerStat = state.inningsStats.bowling.find((b) => b.name === bowler);
    expect(ball.dismissedPlayer).toBe(dismissed);
    expect(ball.bowlerCreditedWicket).toBe(false);
    expect(bowlerStat.wickets).toBe(0);
    expect(state.matchState.striker).toBe(expectedNextBatter);
    expect(state.matchState.nextBatterIndex).toBe(3);
  });

  it('13. enforces free-hit and no-ball dismissal restrictions', () => {
    const state = makeFreshState();

    // No-ball cannot produce bowled wicket.
    expect(() =>
      applyDelivery({
        matchState: state.matchState,
        inningsStats: state.inningsStats,
        outcome: {
          runsOffBat: 0,
          extras: 1,
          extrasType: 'no-ball',
          isWicket: true,
          wicketType: 'bowled',
        },
        seq: 1,
      })
    ).toThrow(/no-ball/i);

    // Valid no-ball triggers free hit.
    step(state, { runsOffBat: 0, extras: 1, extrasType: 'no-ball' });
    expect(state.matchState.isFreeHit).toBe(true);

    // Free hit rejects caught dismissal.
    expect(() =>
      applyDelivery({
        matchState: state.matchState,
        inningsStats: state.inningsStats,
        outcome: {
          runsOffBat: 0,
          extras: 0,
          extrasType: 'none',
          isWicket: true,
          wicketType: 'caught',
        },
        seq: 2,
      })
    ).toThrow(/free hit/i);

    // Wide carries free hit forward.
    step(state, { runsOffBat: 0, extras: 1, extrasType: 'wide' });
    expect(state.matchState.isFreeHit).toBe(true);

    // Run-out IS allowed on free hit, and legal delivery clears free hit.
    step(state, {
      runsOffBat: 0,
      extras: 0,
      extrasType: 'none',
      isWicket: true,
      wicketType: 'run-out',
    });
    expect(state.matchState.isFreeHit).toBe(false);
  });

  it('14. rotates bowlers without consecutive overs and enforces the 4-over (24-ball) cap', () => {
    const state = makeFreshState(99);
    const seenOvers = [];
    let lastBowler = null;

    for (let i = 0; i < 120; i += 1) {
      if (i % 6 === 0) {
        expect(state.matchState.currentBowler).not.toBe(lastBowler);
        lastBowler = state.matchState.currentBowler;
        seenOvers.push(lastBowler);
      }
      step(state, { runsOffBat: 1, extras: 0, extrasType: 'none' });
    }

    const bowlerCounts = seenOvers.reduce((acc, name) => {
      acc[name] = (acc[name] || 0) + 1;
      return acc;
    }, {});

    for (const overs of Object.values(bowlerCounts)) {
      expect(overs).toBeLessThanOrEqual(4);
    }
  });

  it('15. completes innings 1 after 120 legal balls and sets target = score + 1', () => {
    const state = makeFreshState(7);
    let lastResult;
    for (let i = 0; i < 120; i += 1) {
      lastResult = step(state, { runsOffBat: 1, extras: 0, extrasType: 'none' });
    }

    expect(lastResult.events.inningsCompleted).toBe(true);
    expect(lastResult.events.nextInningsStarted).toBe(true);
    expect(state.matchState.currentInnings).toBe(2);
    expect(state.matchState.target).toBe(121);
    expect(state.matchState.lastSeq).toBe(120);
  });

  it('16. completes innings after 10 wickets', () => {
    const state = makeFreshState(11);
    let lastResult;
    for (let i = 0; i < 10; i += 1) {
      lastResult = step(state, {
        runsOffBat: 0,
        extras: 0,
        extrasType: 'none',
        isWicket: true,
        wicketType: 'caught',
      });
    }

    expect(lastResult.events.inningsCompleted).toBe(true);
    expect(state.matchState.currentInnings).toBe(2);
    expect(state.matchState.target).toBe(1);
  });

  it('17 & 18. completes chase when target is reached and computes winner & margin accurately', () => {
    const state = makeFreshState(12);
    // Innings 1: 120 single-run balls = 120/0 -> target 121
    for (let i = 0; i < 120; i += 1) {
      step(state, { runsOffBat: 1, extras: 0, extrasType: 'none' });
    }

    // Lose 2 wickets, then score 21 sixes (126 >= 121) -> chasing team wins by 8 wickets.
    step(state, { runsOffBat: 0, extras: 0, extrasType: 'none', isWicket: true, wicketType: 'bowled' });
    step(state, { runsOffBat: 0, extras: 0, extrasType: 'none', isWicket: true, wicketType: 'lbw' });

    let lastResult;
    for (let i = 0; i < 21; i += 1) {
      lastResult = step(state, { runsOffBat: 6, extras: 0, extrasType: 'none' });
    }

    expect(lastResult.events.matchCompleted).toBe(true);
    expect(state.matchState.status).toBe('completed');
    expect(state.matchState.result).toEqual({
      winner: 'Australia',
      margin: '8 wickets',
      summary: 'Australia won by 8 wickets',
      isTie: false,
    });
  });

  it('18b. determines defending team win by runs when chase falls short', () => {
    const state = makeFreshState(13);
    for (let i = 0; i < 120; i += 1) {
      step(state, { runsOffBat: 1, extras: 0, extrasType: 'none' });
    }
    let lastResult;
    for (let i = 0; i < 120; i += 1) {
      lastResult = step(state, { runsOffBat: 0, extras: 0, extrasType: 'none' });
    }

    expect(lastResult.events.matchCompleted).toBe(true);
    expect(state.matchState.result).toEqual({
      winner: 'India',
      margin: '120 runs',
      summary: 'India won by 120 runs',
      isTie: false,
    });
  });

  it('19. handles tied matches explicitly', () => {
    const state = makeFreshState(14);
    for (let i = 0; i < 120; i += 1) {
      step(state, { runsOffBat: 1, extras: 0, extrasType: 'none' });
    }
    let lastResult;
    for (let i = 0; i < 120; i += 1) {
      lastResult = step(state, { runsOffBat: 1, extras: 0, extrasType: 'none' });
    }

    expect(lastResult.events.matchCompleted).toBe(true);
    expect(state.matchState.result).toEqual({
      winner: null,
      margin: 'Match Tied',
      summary: 'Match tied (120 each)',
      isTie: true,
    });
  });

  it('20. starts a new match cycle cleanly while keeping matchId "demo" and monotonic seq', () => {
    const cycle2 = createInitialMatchCycle({
      matchId: 'demo',
      matchCycle: 2,
      lastSeq: 245,
      rng: createSeededRng(20),
    });

    expect(cycle2.matchState.matchId).toBe('demo');
    expect(cycle2.matchState.matchCycle).toBe(2);
    expect(cycle2.matchState.lastSeq).toBe(245);
    expect(cycle2.matchState.status).toBe('live');
    expect(cycle2.matchState.currentBattingTeam).toBe('Australia'); // alternates on even cycles
  });

  it('generates valid outcomes across 500 seeded deliveries and replays exact totals', () => {
    const state = makeFreshState(2026);
    const innings1Balls = [];

    for (let i = 0; i < 500 && state.matchState.currentInnings === 1; i += 1) {
      const outcome = generateOutcome({
        isFreeHit: state.matchState.isFreeHit,
        rng: state.rng,
      });
      const res = step(state, outcome);
      innings1Balls.push(res.ball);
    }

    const replayed = replayScoreFromBalls(innings1Balls);
    const last = innings1Balls[innings1Balls.length - 1];
    expect(replayed.runs).toBe(last.cumulativeRuns);
    expect(replayed.wickets).toBe(last.cumulativeWickets);
    expect(replayed.legalBalls).toBe(last.cumulativeLegalBalls);
  });
});
