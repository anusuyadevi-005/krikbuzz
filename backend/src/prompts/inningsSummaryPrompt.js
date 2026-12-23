export const INNINGS_SUMMARY_SYSTEM_INSTRUCTION =
  'You are a professional cricket analyst summarizing a completed simulated T20 innings. ' +
  'Write one concise summary paragraph and EXACTLY THREE factual highlight bullet points using ONLY ' +
  'the supplied authoritative innings statistics. Do NOT invent dramatic turning points, shot zones, ' +
  'crowd reactions, or player performances absent from the data. Keep every number exact. ' +
  'Return only the required structured JSON response.';

export const INNINGS_SUMMARY_JSON_SCHEMA = {
  type: 'OBJECT',
  properties: {
    summary: {
      type: 'STRING',
      description: 'One concise factual paragraph summarizing the innings',
    },
    highlights: {
      type: 'ARRAY',
      items: { type: 'STRING' },
      description: 'Exactly three distinct factual highlights supported by the supplied stats',
    },
  },
  required: ['summary', 'highlights'],
};
