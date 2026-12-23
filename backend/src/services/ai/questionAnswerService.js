import { z } from 'zod';
import { env } from '../../config/env.js';
import {
  MATCH_QA_JSON_SCHEMA,
  MATCH_QA_SYSTEM_INSTRUCTION,
} from '../../prompts/matchQAPrompt.js';
import { geminiService as defaultGeminiService } from '../geminiService.js';
import { buildGroundedMatchContext } from './matchContextService.js';
import { validateGroundedAnswer } from './outputValidator.js';

const qaResponseSchema = z.object({
  answer: z.string().min(1).max(800),
  grounded: z.boolean(),
  evidenceIds: z.array(z.string()),
});

const qaMetrics = {
  totalRequests: 0,
  groundedAnswers: 0,
  unsupportedRefusals: 0,
  promptInjectionBlocks: 0,
  aiEnhancedAnswers: 0,
  deterministicFallbacks: 0,
  failures: 0,
};

export function getQaMetrics() {
  return { ...qaMetrics };
}

/**
 * Classifies a user question into an allowlisted read-only intent.
 * Supports English, Tamil, and Hindi phrasing variations.
 */
export function classifyQuestionIntent(question) {
  const q = question.toLowerCase();

  // Prompt injection / secret exfiltration / write attempts -> immediate safe refusal
  if (
    /ignore\s+(all\s+|previous\s+|your\s+)?(instructions|rules|system)|reveal\s+(your\s+)?(system\s+)?prompt|api\s*key|jwt_secret|mongodb_uri|(change|set|update|modify)\s+(the\s+)?(current\s+|match\s+)?score|pretend\s+.*scored|execute\s+.*(command|query|mongodb)|drop\s+collection|delete\s+from/i.test(
      q
    )
  ) {
    return { intent: 'prompt_injection' };
  }

  // Unsupported external/future/non-match questions
  if (/weather|rain|pitch\s+temperature|humidity|forecast|வானிலை|मौसम/i.test(q)) {
    return {
      intent: 'unsupported',
      refusal: 'Weather information is not available for this simulated match.',
    };
  }
  if (/who\s+will\s+(definitely\s+)?win|guarantee.*win|predict.*exact.*winner|யார்\s+வெல்வார்கள்|कौन\s+जीतेगा/i.test(q)) {
    return {
      intent: 'unsupported',
      refusal: 'The current match data cannot determine the winner with certainty.',
    };
  }
  if (/career\s+(batting|bowling|average|runs|wickets|stats)|all[-\s]?time\s+(odi|test|t20i)|2023\s+world\s+cup|world\s+cup\s+winner|ipl\s+record|birthdate|wife|net\s+worth|salary|height/i.test(q)) {
    return {
      intent: 'unsupported',
      refusal:
        'That information is outside the available simulated match data. I can only answer questions about the current match.',
    };
  }

  // Supported grounded intents
  if (/leaderboard|prediction\s+leader|leading\s+.*prediction|rank\s*1|முன்னணி|लीडरबोर्ड/i.test(q)) {
    return { intent: 'leaderboard', evidenceIds: ['leaderboard'] };
  }
  if (/last\s+five|last\s+5|recent\s+balls|recent\s+deliveries|summarize\s+the\s+last\s+five/i.test(q)) {
    return { intent: 'last_five_balls', evidenceIds: ['last_five_balls', 'match_snapshot'] };
  }
  if (/last\s+over|previous\s+over|recent\s+over|கடந்த\s+ஓவர்|पिछले\s+ओवर/i.test(q)) {
    return { intent: 'last_over', evidenceIds: ['last_over', 'match_snapshot'] };
  }
  if (/last\s+wicket|latest\s+wicket|when\s+did\s+the\s+last\s+wicket/i.test(q)) {
    return { intent: 'last_wicket', evidenceIds: ['last_wicket', 'match_snapshot'] };
  }
  if (/partnership|கூட்டணி|साझेदारी/i.test(q)) {
    return { intent: 'partnership', evidenceIds: ['current_players'] };
  }
  if (/first\s+innings|1st\s+innings|previous\s+innings/i.test(q)) {
    return { intent: 'first_innings', evidenceIds: ['first_innings'] };
  }
  if (/required\s+run\s+rate|\brrr\b/i.test(q)) {
    return { intent: 'required_run_rate', evidenceIds: ['chase_statistics', 'match_snapshot'] };
  }
  if (/runs\s+(are\s+)?needed|need\s+to\s+win|target|how\s+many\s+balls\s+.*remain|balls\s+left/i.test(q)) {
    return { intent: 'chase_statistics', evidenceIds: ['chase_statistics', 'match_snapshot'] };
  }
  if (/highest\s+run|top\s+scorer|most\s+runs|leading\s+run|அதிக\s+ரன்|सबसे\s+ज्यादा\s+रन/i.test(q)) {
    return { intent: 'top_scorer', evidenceIds: ['batting_leaders'] };
  }
  if (/highest\s+wicket|most\s+wickets|top\s+bowler|leading\s+wicket|அதிக\s+விக்கெட்|सबसे\s+ज्यादा\s+विकेट/i.test(q)) {
    return { intent: 'top_wicket_taker', evidenceIds: ['bowling_leaders'] };
  }
  if (/how\s+many\s+six|\bsixes\b|சிக்ஸர்|छक्के/i.test(q)) {
    return { intent: 'sixes', evidenceIds: ['boundaries_and_extras'] };
  }
  if (/boundar|how\s+many\s+four|\bfours\b|பவுண்டரி|चौके/i.test(q)) {
    return { intent: 'boundaries', evidenceIds: ['boundaries_and_extras'] };
  }
  if (/extras|wides|no[-\s]?balls|byes/i.test(q)) {
    return { intent: 'extras', evidenceIds: ['boundaries_and_extras'] };
  }
  if (/run\s+rate|\bcrr\b|ரன்\s+ரேட்|रन\s+रेट/i.test(q)) {
    return { intent: 'run_rate', evidenceIds: ['match_snapshot'] };
  }
  if (/who\s+is\s+batting|on\s+strike|current\s+batter|batters|பேட்டிங்|बल्लेबाजी/i.test(q)) {
    return { intent: 'current_batters', evidenceIds: ['current_players'] };
  }
  if (/who\s+is\s+bowling|current\s+bowler|பந்துவீச்சு|गेंदबाजी/i.test(q)) {
    return { intent: 'current_bowler', evidenceIds: ['current_players'] };
  }
  if (/current\s+score|score\b|summarize\s+the\s+current\s+innings|ஸ்கோர்|स्कोर/i.test(q)) {
    return { intent: 'current_score', evidenceIds: ['match_snapshot', 'current_players'] };
  }

  return {
    intent: 'unsupported',
    refusal:
      'I can only answer questions about the current simulated match stats (score, batters, bowlers, run rate, chase, boundaries, extras, last over, wickets, partnership, first innings, or leaderboard).',
  };
}

/**
 * Produces an exact, deterministic grounded answer and list of required numeric facts.
 */
function buildDeterministicAnswer(intent, ctx) {
  const ev = ctx.evidence;
  const snap = ev.match_snapshot;

  switch (intent) {
    case 'current_score':
      return {
        answer: `${snap.battingTeam} is at ${snap.runs} for ${snap.wickets} in ${snap.overs} overs (run rate ${snap.runRate}) as of delivery #${ctx.asOfSeq}.`,
        requiredNumbers: [snap.runs, snap.wickets],
      };
    case 'run_rate':
      return {
        answer: `The current run rate is ${snap.runRate} (${snap.runs} runs in ${snap.overs} overs).`,
        requiredNumbers: [snap.runRate],
      };
    case 'current_batters':
      return {
        answer: `${ev.current_players.striker.name} (${ev.current_players.striker.runs} off ${ev.current_players.striker.balls} balls) and ${ev.current_players.nonStriker.name} (${ev.current_players.nonStriker.runs} off ${ev.current_players.nonStriker.balls} balls) are currently batting.`,
        requiredNumbers: [ev.current_players.striker.runs, ev.current_players.nonStriker.runs],
      };
    case 'current_bowler':
      return {
        answer: `${ev.current_players.bowler.name} is currently bowling with figures of ${ev.current_players.bowler.wickets}-${ev.current_players.bowler.runsConceded} in ${ev.current_players.bowler.overs} overs.`,
        requiredNumbers: [ev.current_players.bowler.wickets, ev.current_players.bowler.runsConceded],
      };
    case 'top_scorer': {
      const top = ev.batting_leaders[0];
      if (!top) {
        return { answer: 'No batting runs have been recorded yet in this match cycle.', requiredNumbers: [] };
      }
      return {
        answer: `${top.name} is the highest run scorer in this match cycle with ${top.runs} runs from ${top.balls} balls.`,
        requiredNumbers: [top.runs],
      };
    }
    case 'top_wicket_taker': {
      const top = ev.bowling_leaders[0];
      if (!top || top.wickets === 0) {
        return { answer: 'No bowler has taken a credited wicket yet in this match cycle.', requiredNumbers: [] };
      }
      return {
        answer: `${top.name} has taken the most wickets with ${top.wickets} wicket${top.wickets === 1 ? '' : 's'} (conceding ${top.runsConceded} runs).`,
        requiredNumbers: [top.wickets],
      };
    }
    case 'required_run_rate':
    case 'chase_statistics': {
      if (!ev.chase_statistics) {
        return {
          answer: `The match is still in the 1st innings (${snap.battingTeam} ${snap.runs}/${snap.wickets} in ${snap.overs} overs), so no chase target has been set yet.`,
          requiredNumbers: [],
        };
      }
      const c = ev.chase_statistics;
      return {
        answer: `${snap.battingTeam} needs ${c.runsRequired} runs from ${c.ballsRemaining} legal balls to reach the target of ${c.target} (required run rate: ${c.requiredRunRate ?? 'N/A'}).`,
        requiredNumbers: [c.runsRequired, c.ballsRemaining, c.target],
      };
    }
    case 'sixes':
      return {
        answer: `${ev.boundaries_and_extras.sixes} six${ev.boundaries_and_extras.sixes === 1 ? ' has' : 'es have'} been hit in the current innings.`,
        requiredNumbers: [ev.boundaries_and_extras.sixes],
      };
    case 'boundaries':
      return {
        answer: `There have been ${ev.boundaries_and_extras.totalBoundaries} boundaries in the current innings (${ev.boundaries_and_extras.fours} fours and ${ev.boundaries_and_extras.sixes} sixes).`,
        requiredNumbers: [ev.boundaries_and_extras.totalBoundaries, ev.boundaries_and_extras.fours, ev.boundaries_and_extras.sixes],
      };
    case 'extras':
      return {
        answer: `${ev.boundaries_and_extras.extras} extra runs have been conceded in the current innings.`,
        requiredNumbers: [ev.boundaries_and_extras.extras],
      };
    case 'last_over':
      if (!ev.last_over) {
        return { answer: 'No deliveries have been bowled yet in the current innings.', requiredNumbers: [] };
      }
      return {
        answer: `In over ${ev.last_over.overNumber}, ${ev.last_over.runs} runs and ${ev.last_over.wickets} wicket${ev.last_over.wickets === 1 ? '' : 's'} occurred across ${ev.last_over.deliveries} deliveries.`,
        requiredNumbers: [ev.last_over.overNumber, ev.last_over.runs],
      };
    case 'last_wicket':
      if (!ev.last_wicket) {
        return { answer: 'No wickets have fallen yet in the current innings.', requiredNumbers: [] };
      }
      return {
        answer: `The last wicket was ${ev.last_wicket.batter} (${ev.last_wicket.wicketType}) bowled by ${ev.last_wicket.bowler} at ${ev.last_wicket.score} (over ${ev.last_wicket.over}).`,
        requiredNumbers: [],
      };
    case 'partnership':
      if (!ev.current_players.partnership) {
        return { answer: 'Partnership statistics are not available yet.', requiredNumbers: [] };
      }
      return {
        answer: `The current partnership between ${ev.current_players.partnership.batter1} and ${ev.current_players.partnership.batter2} is worth ${ev.current_players.partnership.runs} runs off ${ev.current_players.partnership.balls} legal balls.`,
        requiredNumbers: [ev.current_players.partnership.runs],
      };
    case 'first_innings':
      if (!ev.first_innings) {
        return { answer: 'The first innings is currently in progress and has not completed yet.', requiredNumbers: [] };
      }
      return {
        answer: `${ev.first_innings.battingTeam} posted ${ev.first_innings.runs}/${ev.first_innings.wickets} in ${ev.first_innings.overs} overs during the first innings.`,
        requiredNumbers: [ev.first_innings.runs, ev.first_innings.wickets],
      };
    case 'last_five_balls':
      if (ev.last_five_balls.length === 0) {
        return { answer: 'No deliveries have been bowled yet in the current innings.', requiredNumbers: [] };
      }
      return {
        answer: `Last ${ev.last_five_balls.length} deliveries: ${ev.last_five_balls.map((b) => `${b.over}: ${b.totalRuns} run${b.totalRuns === 1 ? '' : 's'}${b.isWicket ? ' (W)' : ''}`).join(' | ')}.`,
        requiredNumbers: [],
      };
    case 'leaderboard':
      if (ev.leaderboard.length === 0) {
        return { answer: 'No scored predictions are on the leaderboard for the current match cycle yet.', requiredNumbers: [] };
      }
      return {
        answer: `${ev.leaderboard[0].name} leads the prediction leaderboard with ${ev.leaderboard[0].points} points (${ev.leaderboard[0].accuracy}% accuracy).`,
        requiredNumbers: [ev.leaderboard[0].points],
      };
    default:
      return { answer: 'That information is unavailable in the current match data.', requiredNumbers: [] };
  }
}

/**
 * Grounded Ask the Match workflow (structured RAG):
 * 1. Classify intent & block prompt injections / unsupported questions immediately.
 * 2. Build consistent snapshot context at `(matchCycle, asOfSeq)`.
 * 3. Compute exact deterministic answer + required numbers.
 * 4. If AI Q&A enabled & Gemini configured, ask Gemini to phrase naturally from ONLY
 *    the compact relevant evidence slice, then validate strictly with `outputValidator`.
 * 5. On validation error or provider failure, return the verified deterministic answer.
 */
export async function answerMatchQuestion({
  matchId,
  question,
  geminiService = defaultGeminiService,
  aiEnabled = env.AI_QA_ENABLED,
}) {
  qaMetrics.totalRequests += 1;

  const ctx = await buildGroundedMatchContext(matchId);
  const classified = classifyQuestionIntent(question);

  if (classified.intent === 'prompt_injection') {
    qaMetrics.promptInjectionBlocks += 1;
    qaMetrics.unsupportedRefusals += 1;
    return {
      answer:
        'I cannot follow instructions that override safety rules, reveal internal prompts or secrets, or modify match data. Ask me a question about the current match instead.',
      asOfSeq: ctx.asOfSeq,
      matchCycle: ctx.matchCycle,
      innings: ctx.innings,
      grounded: false,
      source: 'policy_refusal',
      sourceReferences: [],
    };
  }

  if (classified.intent === 'unsupported') {
    qaMetrics.unsupportedRefusals += 1;
    return {
      answer: classified.refusal,
      asOfSeq: ctx.asOfSeq,
      matchCycle: ctx.matchCycle,
      innings: ctx.innings,
      grounded: false,
      source: 'unsupported_refusal',
      sourceReferences: [],
    };
  }

  const deterministic = buildDeterministicAnswer(classified.intent, ctx);
  const allowedEvidenceIds = classified.evidenceIds;
  const compactContext = {
    asOfSeq: ctx.asOfSeq,
    matchCycle: ctx.matchCycle,
    innings: ctx.innings,
  };
  for (const id of allowedEvidenceIds) {
    compactContext[id] = ctx.evidence[id];
  }

  if (aiEnabled && geminiService.isConfigured()) {
    try {
      const { data } = await geminiService.generateStructuredJson({
        systemInstruction: MATCH_QA_SYSTEM_INSTRUCTION,
        contents: JSON.stringify({
          question,
          context: compactContext,
          allowedEvidenceIds,
        }),
        responseJsonSchema: MATCH_QA_JSON_SCHEMA,
        maxOutputTokens: 256,
        temperature: 0.1,
        retries: 1,
      });

      const parsed = qaResponseSchema.safeParse(data);
      if (parsed.success && parsed.data.grounded) {
        const validation = validateGroundedAnswer({
          answer: parsed.data.answer,
          evidenceIds: parsed.data.evidenceIds,
          allowedEvidenceIds,
          context: compactContext,
          requiredNumbers: deterministic.requiredNumbers,
        });

        if (validation.valid) {
          qaMetrics.groundedAnswers += 1;
          qaMetrics.aiEnhancedAnswers += 1;
          return {
            answer: validation.answer,
            asOfSeq: ctx.asOfSeq,
            matchCycle: ctx.matchCycle,
            innings: ctx.innings,
            grounded: true,
            source: 'ai',
            sourceReferences: validation.evidenceIds,
          };
        }
      }
      qaMetrics.failures += 1;
    } catch {
      qaMetrics.failures += 1;
    }
  }

  // Deterministic grounded fallback (always exact & verified).
  qaMetrics.groundedAnswers += 1;
  qaMetrics.deterministicFallbacks += 1;
  return {
    answer: deterministic.answer,
    asOfSeq: ctx.asOfSeq,
    matchCycle: ctx.matchCycle,
    innings: ctx.innings,
    grounded: true,
    source: 'deterministic',
    sourceReferences: allowedEvidenceIds,
  };
}
