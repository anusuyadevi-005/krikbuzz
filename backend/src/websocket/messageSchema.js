/**
 * Canonical WebSocket message serializer shared by BOTH live broadcasting
 * and historical MongoDB replay so every client always receives the exact same schema.
 */
export function buildBallMessage(ball) {
  const isoTimestamp =
    ball.timestamp instanceof Date
      ? ball.timestamp.toISOString()
      : new Date(ball.timestamp || Date.now()).toISOString();

  return {
    type: 'ball',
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
    isLegal: Boolean(ball.isLegal),
    isFreeHit: Boolean(ball.isFreeHit),
    isWicket: Boolean(ball.isWicket),
    wicketType: ball.wicketType,
    dismissedPlayer: ball.dismissedPlayer ?? null,
    bowlerCreditedWicket: Boolean(ball.bowlerCreditedWicket),
    cumulativeRuns: ball.cumulativeRuns,
    cumulativeWickets: ball.cumulativeWickets,
    cumulativeLegalBalls: ball.cumulativeLegalBalls,
    runRate: ball.runRate,
    commentaryStatus: ball.commentaryStatus ?? 'pending',
    commentarySource: ball.commentarySource ?? 'deterministic',
    commentary: ball.commentary,
    timestamp: isoTimestamp,
  };
}

export function buildSyncMessage({ matchId, lastSeq, replayCount }) {
  return {
    type: 'sync',
    matchId,
    state: 'live',
    lastSeq,
    replayCount,
  };
}

export function buildMatchEventMessage(eventName, payload) {
  return {
    type: 'match_event',
    event: eventName,
    ...payload,
  };
}
