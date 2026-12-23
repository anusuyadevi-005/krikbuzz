import { z } from 'zod';
import { formatOvers } from '../../engine/scoringEngine.js';
import {
  BATCH_COMMENTARY_JSON_SCHEMA,
  COMMENTARY_SYSTEM_INSTRUCTION,
} from '../../prompts/commentaryPrompt.js';
import { geminiService as defaultGeminiService } from '../geminiService.js';
import { validateCommentaryOutput } from './outputValidator.js';

const batchResponseSchema = z.object({
  items: z.array(
    z.object({
      seq: z.number().int().min(1),
      commentary: z.string().min(1).max(320),
    })
  ),
});

/**
 * Builds the minimal authoritative context for one delivery.
 * Excludes user profiles, tokens, private chat messages, and credentials.
 */
export function buildBallCommentaryContext(ball, teams) {
  const battingTeam =
    ball.innings === 1
      ? ball.matchCycle % 2 === 1
        ? teams?.teamA?.name || 'India'
        : teams?.teamB?.name || 'Australia'
      : ball.matchCycle % 2 === 1
        ? teams?.teamB?.name || 'Australia'
        : teams?.teamA?.name || 'India';

  const bowlingTeam =
    battingTeam === (teams?.teamA?.name || 'India')
      ? teams?.teamB?.name || 'Australia'
      : teams?.teamA?.name || 'India';

  return {
    matchId: ball.matchId,
    matchCycle: ball.matchCycle,
    seq: ball.seq,
    innings: ball.innings,
    over: ball.over + 1,
    ballNumber: ball.ballNumber,
    battingTeam,
    bowlingTeam,
    batter: ball.batter,
    nonStriker: ball.nonStriker,
    bowler: ball.bowler,
    runsOffBat: ball.runsOffBat,
    extras: ball.extras,
    extrasType: ball.extrasType,
    totalRuns: ball.totalRuns,
    isWicket: Boolean(ball.isWicket),
    wicketType: ball.wicketType,
    dismissedPlayer: ball.dismissedPlayer ?? null,
    isLegal: Boolean(ball.isLegal),
    isFreeHit: Boolean(ball.isFreeHit),
    scoreAfterBall: {
      runs: ball.cumulativeRuns,
      wickets: ball.cumulativeWickets,
      overs: formatOvers(ball.cumulativeLegalBalls),
    },
  };
}

/**
 * Generates and individually validates AI commentary for a micro-batch of balls.
 * Maps every returned item strictly by `seq` and rejects hallucinated items individually.
 */
export async function generateBatchCommentary(
  balls,
  teams,
  { geminiService = defaultGeminiService } = {}
) {
  const contexts = balls.map((ball) => buildBallCommentaryContext(ball, teams));
  const contextBySeq = new Map(contexts.map((c) => [c.seq, c]));

  const contents =
    'Generate distinct, grounded commentary for each delivery below. ' +
    'Return one item per seq without combining deliveries:\n' +
    JSON.stringify({ deliveries: contexts });

  const { data, latencyMs } = await geminiService.generateStructuredJson({
    systemInstruction: COMMENTARY_SYSTEM_INSTRUCTION,
    contents,
    responseJsonSchema: BATCH_COMMENTARY_JSON_SCHEMA,
    maxOutputTokens: Math.min(1024, 140 * contexts.length),
    temperature: 0.25,
    retries: 1,
  });

  const parsed = batchResponseSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error('Gemini returned invalid commentary batch schema');
  }

  const results = new Map();
  const perBallLatency = Math.round(latencyMs / Math.max(1, contexts.length));

  for (const item of parsed.data.items) {
    const context = contextBySeq.get(item.seq);
    if (!context) continue;

    const check = validateCommentaryOutput({ text: item.commentary, context });
    if (check.valid) {
      results.set(item.seq, {
        ok: true,
        commentary: check.text,
        source: 'ai',
        aiModel: geminiService.model,
        aiLatencyMs: perBallLatency,
      });
    } else {
      results.set(item.seq, {
        ok: false,
        reason: check.reason,
      });
    }
  }

  // Any seq omitted by the model is flagged as failed for retry/fallback.
  for (const ctx of contexts) {
    if (!results.has(ctx.seq)) {
      results.set(ctx.seq, { ok: false, reason: 'Missing seq in batch response' });
    }
  }

  return results;
}
