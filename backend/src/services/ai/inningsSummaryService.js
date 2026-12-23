import { z } from 'zod';
import {
  INNINGS_SUMMARY_JSON_SCHEMA,
  INNINGS_SUMMARY_SYSTEM_INSTRUCTION,
} from '../../prompts/inningsSummaryPrompt.js';
import Ball from '../../models/Ball.js';
import InningsStats from '../../models/InningsStats.js';
import InningsSummary from '../../models/InningsSummary.js';
import { geminiService as defaultGeminiService } from '../geminiService.js';
import { validateInningsSummary } from './outputValidator.js';

const summarySchema = z.object({
  summary: z.string().min(15).max(600),
  highlights: z.array(z.string().min(10).max(260)).length(3),
});

/**
 * Builds deterministic innings facts and fallback summary with EXACTLY 3 highlights.
 */
export async function buildInningsSummaryContext({ matchId, matchCycle, innings }) {
  const [stats, balls] = await Promise.all([
    InningsStats.findOne({ matchId, matchCycle, innings }).lean(),
    Ball.find({ matchId, matchCycle, innings }).sort({ seq: 1 }).lean(),
  ]);

  if (!stats || balls.length === 0) return null;

  const finalSeq = balls[balls.length - 1].seq;
  const powerplayRuns = balls
    .filter((b) => b.over < 6)
    .reduce((sum, b) => sum + b.totalRuns, 0);
  const sixes = balls.filter((b) => b.runsOffBat === 6).length;
  const fours = balls.filter((b) => b.runsOffBat === 4).length;

  const topBatterObj = [...stats.batting].sort(
    (a, b) => b.runs - a.runs || a.balls - b.balls
  )[0];
  const topBowlerObj = [...stats.bowling].sort(
    (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded
  )[0];

  const context = {
    matchId,
    matchCycle,
    innings,
    battingTeam: stats.battingTeam,
    bowlingTeam: stats.bowlingTeam,
    finalScore: {
      runs: stats.runs,
      wickets: stats.wickets,
      overs: stats.overs,
      legalBalls: stats.legalBalls,
    },
    powerplayRuns,
    fours,
    sixes,
    extras: stats.extras?.total ?? 0,
    topBatter: topBatterObj
      ? { name: topBatterObj.name, runs: topBatterObj.runs, balls: topBatterObj.balls }
      : null,
    topBowler:
      topBowlerObj && topBowlerObj.legalBalls > 0
        ? {
            name: topBowlerObj.name,
            wickets: topBowlerObj.wickets,
            runsConceded: topBowlerObj.runsConceded,
            overs: topBowlerObj.overs,
          }
        : null,
  };

  const fallbackSummary = `${stats.battingTeam} completed innings ${innings} with ${stats.runs} runs for ${stats.wickets} wicket${stats.wickets === 1 ? '' : 's'} in ${stats.overs} overs against ${stats.bowlingTeam}.`;

  const highlights = [
    context.topBatter
      ? `${context.topBatter.name} top-scored with ${context.topBatter.runs} runs off ${context.topBatter.balls} balls.`
      : `${stats.battingTeam} recorded ${fours} fours and ${sixes} sixes in the innings.`,
    `${stats.battingTeam} scored ${powerplayRuns} runs during the powerplay (first six overs).`,
    context.topBowler && context.topBowler.wickets > 0
      ? `${context.topBowler.name} led the bowling with ${context.topBowler.wickets} wicket${context.topBowler.wickets === 1 ? '' : 's'} for ${context.topBowler.runsConceded} runs.`
      : `The innings featured ${fours} fours, ${sixes} sixes, and ${context.extras} extra runs.`,
  ];

  return {
    finalSeq,
    context,
    fallbackSummary,
    fallbackHighlights: highlights,
  };
}

/**
 * Ensures an `InningsSummary` job document exists (idempotent via unique index).
 */
export async function scheduleInningsSummaryJob({ matchId, matchCycle, innings }) {
  const built = await buildInningsSummaryContext({ matchId, matchCycle, innings });
  if (!built) return null;

  try {
    const doc = await InningsSummary.findOneAndUpdate(
      { matchId, matchCycle, innings },
      {
        $setOnInsert: {
          matchId,
          matchCycle,
          innings,
          finalSeq: built.finalSeq,
          battingTeam: built.context.battingTeam,
          bowlingTeam: built.context.bowlingTeam,
          finalScore: built.context.finalScore,
          topBatter: built.context.topBatter || { name: null, runs: 0, balls: 0 },
          topBowler: built.context.topBowler || {
            name: null,
            wickets: 0,
            runsConceded: 0,
            overs: '0.0',
          },
          summary: built.fallbackSummary,
          highlights: built.fallbackHighlights,
          status: 'pending',
          source: 'deterministic',
        },
      },
      { upsert: true, new: true }
    );
    return doc;
  } catch (err) {
    if (err?.code === 11000) {
      return InningsSummary.findOne({ matchId, matchCycle, innings });
    }
    throw err;
  }
}

/**
 * Attempts AI generation for an innings summary, validating exactly 3 factual highlights.
 * Falls back cleanly to verified deterministic facts if Gemini is unavailable or fails validation.
 */
export async function generateInningsSummaryWithAi(
  built,
  { geminiService = defaultGeminiService } = {}
) {
  const { data, latencyMs } = await geminiService.generateStructuredJson({
    systemInstruction: INNINGS_SUMMARY_SYSTEM_INSTRUCTION,
    contents: JSON.stringify(built.context),
    responseJsonSchema: INNINGS_SUMMARY_JSON_SCHEMA,
    maxOutputTokens: 350,
    temperature: 0.2,
    retries: 1,
  });

  const parsed = summarySchema.safeParse(data);
  if (!parsed.success) {
    throw new Error('Invalid innings summary schema from Gemini');
  }

  const check = validateInningsSummary({
    summary: parsed.data.summary,
    highlights: parsed.data.highlights,
    context: built.context,
  });

  if (!check.valid) {
    throw new Error(`Summary validation failed: ${check.reason}`);
  }

  return {
    summary: check.summary,
    highlights: check.highlights,
    source: 'ai',
    aiModel: geminiService.model,
    aiLatencyMs: latencyMs,
  };
}
