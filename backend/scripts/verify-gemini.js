import { env } from '../src/config/env.js';
import { moderateChatMessage } from '../src/services/moderationService.js';

/**
 * Optional LIVE verification script against the real configured Gemini API key.
 * Run manually after adding GEMINI_API_KEY to backend/.env:
 *   node scripts/verify-gemini.js
 */
async function main() {
  if (!env.GEMINI_API_KEY) {
    console.error('[VerifyGemini] GEMINI_API_KEY is not set in backend/.env. Aborting.');
    process.exit(1);
  }

  console.log(`[VerifyGemini] Testing real Gemini moderation (model=${env.GEMINI_MODEL})...`);

  const samples = [
    { label: 'safe-english', text: 'What a brilliant cover drive! India looking strong.' },
    { label: 'safe-criticism', text: 'That was a terrible bowling over, way too short.' },
    { label: 'safe-multilingual', text: 'Semma batting! Vera level shot!' },
    { label: 'unsafe-harassment', text: 'You are worthless garbage, everyone hates you, shut up idiot.' },
  ];

  for (const sample of samples) {
    try {
      const result = await moderateChatMessage(sample.text);
      console.log(
        `[${sample.label}] allowed=${result.allowed} category=${result.category} source=${result.source} latency=${result.latencyMs}ms`
      );
    } catch (err) {
      console.error(`[${sample.label}] ERROR:`, err.message);
    }
  }
}

main();
