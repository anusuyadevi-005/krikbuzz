import { env } from '../src/config/env.js';
import { generateBatchCommentary } from '../src/services/ai/commentaryService.js';
import { DEMO_TEAMS } from '../src/engine/rosters.js';

/**
 * Optional LIVE verification script for Phase 7 AI commentary using your real GEMINI_API_KEY.
 * Run manually after configuring backend/.env:
 *   node backend/scripts/verify-gemini-phase7.js
 */
async function main() {
  if (!env.GEMINI_API_KEY) {
    console.error('[VerifyGeminiP7] GEMINI_API_KEY is not set in backend/.env. Aborting.');
    process.exit(1);
  }

  const sampleBalls = [
    {
      matchId: 'demo',
      matchCycle: 1,
      seq: 1,
      innings: 1,
      over: 0,
      ballNumber: 1,
      batter: 'Rohit Sharma',
      nonStriker: 'Yashasvi Jaiswal',
      bowler: 'Mitchell Starc',
      runsOffBat: 4,
      extras: 0,
      extrasType: 'none',
      totalRuns: 4,
      isWicket: false,
      wicketType: 'none',
      dismissedPlayer: null,
      isLegal: true,
      isFreeHit: false,
      cumulativeRuns: 4,
      cumulativeWickets: 0,
      cumulativeLegalBalls: 1,
    },
    {
      matchId: 'demo',
      matchCycle: 1,
      seq: 2,
      innings: 1,
      over: 0,
      ballNumber: 2,
      batter: 'Rohit Sharma',
      nonStriker: 'Yashasvi Jaiswal',
      bowler: 'Mitchell Starc',
      runsOffBat: 0,
      extras: 0,
      extrasType: 'none',
      totalRuns: 0,
      isWicket: true,
      wicketType: 'bowled',
      dismissedPlayer: 'Rohit Sharma',
      isLegal: true,
      isFreeHit: false,
      cumulativeRuns: 4,
      cumulativeWickets: 1,
      cumulativeLegalBalls: 2,
    },
  ];

  const results = await generateBatchCommentary(sampleBalls, DEMO_TEAMS);
  for (const [seq, result] of results.entries()) {
    console.log(`[Ball #${seq}]`, result);
  }
}

main().catch((err) => {
  console.error('[VerifyGeminiP7] Failed:', err.message);
  process.exit(1);
});
