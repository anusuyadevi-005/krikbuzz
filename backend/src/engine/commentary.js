/**
 * Generates deterministic, fact-only delivery descriptions for Phase 3.
 * Never invents player actions, shot zones, or AI commentary.
 * AI commentary will be generated asynchronously in a future phase.
 *
 * @param {{
 *   runsOffBat: number,
 *   extras: number,
 *   extrasType: string,
 *   totalRuns: number,
 *   isWicket: boolean,
 *   wicketType: string,
 *   dismissedPlayer: string | null,
 *   isFreeHit: boolean,
 * }} ball
 * @returns {string}
 */
export function generateDeterministicCommentary(ball) {
  const freeHitPrefix = ball.isFreeHit ? 'Free hit. ' : '';

  if (ball.isWicket) {
    const labelMap = {
      bowled: 'Bowled',
      caught: 'Caught',
      lbw: 'LBW',
      'run-out': 'Run out',
    };
    const dismissalText = labelMap[ball.wicketType] || 'Out';
    const runsSuffix =
      ball.totalRuns > 0
        ? ` ${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'} scored.`
        : '';
    return `${freeHitPrefix}WICKET! ${ball.dismissedPlayer} dismissed (${dismissalText}).${runsSuffix}`;
  }

  if (ball.extrasType === 'wide') {
    return `${freeHitPrefix}Wide ball. ${ball.extras} extra run${ball.extras === 1 ? '' : 's'} added.`;
  }

  if (ball.extrasType === 'no-ball') {
    const batSuffix =
      ball.runsOffBat > 0
        ? ` plus ${ball.runsOffBat} run${ball.runsOffBat === 1 ? '' : 's'} off the bat`
        : '';
    return `${freeHitPrefix}No-ball. 1 extra run${batSuffix}. Next delivery is a free hit.`;
  }

  if (ball.extrasType === 'bye') {
    return `${freeHitPrefix}Bye. ${ball.extras} extra run${ball.extras === 1 ? '' : 's'} added.`;
  }

  if (ball.extrasType === 'leg-bye') {
    return `${freeHitPrefix}Leg-bye. ${ball.extras} extra run${ball.extras === 1 ? '' : 's'} added.`;
  }

  if (ball.runsOffBat === 6) {
    return `${freeHitPrefix}SIX! Six runs added to the total.`;
  }

  if (ball.runsOffBat === 4) {
    return `${freeHitPrefix}FOUR! Four runs added to the total.`;
  }

  if (ball.runsOffBat === 0) {
    return `${freeHitPrefix}Dot ball. No run scored.`;
  }

  return `${freeHitPrefix}${ball.runsOffBat} run${ball.runsOffBat === 1 ? '' : 's'} scored.`;
}
