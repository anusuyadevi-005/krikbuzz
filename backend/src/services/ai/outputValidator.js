import { DEMO_TEAMS } from '../../engine/rosters.js';

const ALL_KNOWN_PLAYERS = Array.from(
  new Set([
    ...DEMO_TEAMS.teamA.players.map((p) => p.name),
    ...DEMO_TEAMS.teamB.players.map((p) => p.name),
  ])
);

const BANNED_LEAK_PATTERNS = [
  /GEMINI_API_KEY/i,
  /JWT_SECRET/i,
  /MONGODB_URI/i,
  /AIza[0-9A-Za-z\-_]{20,}/,
  /system\s+instruction/i,
  /You are the Krikbuzz Live match assistant/i,
  /You are a professional cricket commentator/i,
];

// Terms that commonly indicate invented visual/sensory details absent from ball data.
const DISALLOWED_VISUAL_WORDS = [
  'bouncer',
  'yorker',
  'googly',
  'doosra',
  'km/h',
  'kmph',
  'mph',
  'stadium crowd',
  'crowd erupts',
  'crowd roars',
  'mid-wicket',
  'deep square',
  'long-off',
  'long-on',
  'cover drive',
  'pull shot',
  'hook shot',
  'reverse sweep',
];

function extractIntegersFromText(text) {
  const matches = String(text || '').match(/\d+(?:\.\d+)?/g) || [];
  return matches.map((m) => Number(m)).filter((n) => Number.isFinite(n));
}

function collectAllowedNumbers(obj, set = new Set()) {
  if (obj === null || obj === undefined) return set;
  if (typeof obj === 'number' && Number.isFinite(obj)) {
    set.add(obj);
    set.add(Math.trunc(obj));
    set.add(Math.round(obj * 100) / 100);
    set.add(Math.round(obj * 10) / 10);
    return set;
  }
  if (typeof obj === 'string') {
    for (const num of extractIntegersFromText(obj)) {
      set.add(num);
      set.add(Math.trunc(num));
    }
    return set;
  }
  if (Array.isArray(obj)) {
    for (const item of obj) collectAllowedNumbers(item, set);
    return set;
  }
  if (typeof obj === 'object') {
    for (const val of Object.values(obj)) collectAllowedNumbers(val, set);
  }
  return set;
}

export function containsSecretOrPromptLeak(text) {
  return BANNED_LEAK_PATTERNS.some((re) => re.test(String(text || '')));
}

/**
 * Validates AI-generated ball commentary against authoritative ball context.
 * Rejects invented numbers, unknown/other player names, visual hallucinations,
 * secret leaks, or overly verbose outputs.
 */
export function validateCommentaryOutput({ text, context }) {
  if (typeof text !== 'string') {
    return { valid: false, reason: 'Commentary must be a string' };
  }

  const trimmed = text.trim();
  if (trimmed.length < 6 || trimmed.length > 320) {
    return { valid: false, reason: 'Commentary length out of range' };
  }

  if (containsSecretOrPromptLeak(trimmed)) {
    return { valid: false, reason: 'Disallowed prompt or secret pattern' };
  }

  const lower = trimmed.toLowerCase();
  for (const term of DISALLOWED_VISUAL_WORDS) {
    if (lower.includes(term)) {
      return { valid: false, reason: `Invented detail detected: ${term}` };
    }
  }

  // Reject any roster player NOT involved in this exact delivery.
  const allowedPlayers = new Set(
    [context.batter, context.nonStriker, context.bowler, context.dismissedPlayer]
      .filter(Boolean)
      .map((name) => name.toLowerCase())
  );

  for (const playerName of ALL_KNOWN_PLAYERS) {
    const surname = playerName.split(' ').slice(-1)[0].toLowerCase();
    const fullLower = playerName.toLowerCase();
    const isAllowed = allowedPlayers.has(fullLower);
    if (!isAllowed && (lower.includes(fullLower) || new RegExp(`\\b${surname}\\b`, 'i').test(trimmed))) {
      // Allow common English words only if not an unambiguous surname (none of our surnames are common verbs).
      if (surname.length >= 4) {
        return { valid: false, reason: `Uninvolved player referenced: ${playerName}` };
      }
    }
  }

  // Every number mentioned in commentary must exist in the authoritative context
  // (or be a small factual count 0..6 for standard delivery phrasing / wickets / balls).
  const allowedNumbers = collectAllowedNumbers(context);
  for (let i = 0; i <= 6; i += 1) allowedNumbers.add(i);
  if (typeof context.scoreAfterBall?.wickets === 'number') {
    allowedNumbers.add(context.scoreAfterBall.wickets);
  }

  const textNumbers = extractIntegersFromText(trimmed);
  for (const num of textNumbers) {
    const matched =
      allowedNumbers.has(num) ||
      Array.from(allowedNumbers).some((allowed) => Math.abs(allowed - num) <= 0.05);
    if (!matched) {
      return { valid: false, reason: `Unsupported numeric claim: ${num}` };
    }
  }

  return { valid: true, text: trimmed };
}

/**
 * Validates AI-generated Q&A answer against allowed context evidence and numeric facts.
 */
export function validateGroundedAnswer({
  answer,
  evidenceIds,
  allowedEvidenceIds,
  context,
  requiredNumbers = [],
}) {
  if (typeof answer !== 'string' || !answer.trim()) {
    return { valid: false, reason: 'Empty answer' };
  }

  const trimmed = answer.trim();
  if (trimmed.length > 800) {
    return { valid: false, reason: 'Answer exceeds max length' };
  }

  if (containsSecretOrPromptLeak(trimmed)) {
    return { valid: false, reason: 'Secret or prompt leak detected' };
  }

  const safeEvidence = Array.isArray(evidenceIds)
    ? evidenceIds.filter((id) => allowedEvidenceIds.includes(id))
    : [];

  if (safeEvidence.length === 0) {
    return { valid: false, reason: 'No valid evidenceIds referenced' };
  }

  // Ensure every required deterministic statistic appears accurately if provided.
  const textNumbers = extractIntegersFromText(trimmed);
  for (const reqNum of requiredNumbers) {
    const present = textNumbers.some((n) => Math.abs(n - reqNum) <= 0.05);
    if (!present) {
      return { valid: false, reason: `Missing required factual value: ${reqNum}` };
    }
  }

  // Reject fabricated large numbers absent from supplied context.
  const allowedNumbers = collectAllowedNumbers(context);
  for (let i = 0; i <= 10; i += 1) allowedNumbers.add(i);
  for (const num of textNumbers) {
    const ok = Array.from(allowedNumbers).some((allowed) => Math.abs(allowed - num) <= 0.05);
    if (!ok) {
      return { valid: false, reason: `Unsupported number in answer: ${num}` };
    }
  }

  return { valid: true, answer: trimmed, evidenceIds: safeEvidence };
}

/**
 * Validates an AI innings summary (must contain concise paragraph + EXACTLY 3 highlights).
 */
export function validateInningsSummary({ summary, highlights, context }) {
  if (typeof summary !== 'string' || summary.trim().length < 15 || summary.trim().length > 600) {
    return { valid: false, reason: 'Invalid summary paragraph length' };
  }

  if (!Array.isArray(highlights) || highlights.length !== 3) {
    return { valid: false, reason: 'Highlights must contain exactly 3 items' };
  }

  const cleanedHighlights = highlights.map((h) => (typeof h === 'string' ? h.trim() : ''));
  if (cleanedHighlights.some((h) => h.length < 10 || h.length > 260)) {
    return { valid: false, reason: 'Invalid highlight item length' };
  }

  const combined = `${summary} ${cleanedHighlights.join(' ')}`;
  if (containsSecretOrPromptLeak(combined)) {
    return { valid: false, reason: 'Secret or prompt leak detected' };
  }

  const allowedNumbers = collectAllowedNumbers(context);
  for (let i = 0; i <= 20; i += 1) allowedNumbers.add(i);
  for (const num of extractIntegersFromText(combined)) {
    const ok = Array.from(allowedNumbers).some((allowed) => Math.abs(allowed - num) <= 0.05);
    if (!ok) {
      return { valid: false, reason: `Unsupported number in summary: ${num}` };
    }
  }

  return { valid: true, summary: summary.trim(), highlights: cleanedHighlights };
}
