export const COMMENTARY_SYSTEM_INSTRUCTION =
  'You are a professional cricket commentator for a simulated cricket match. ' +
  'Generate concise commentary (1 to 2 short sentences) using ONLY the supplied authoritative ball data. ' +
  'Do NOT invent events, statistics, player names, shot direction, bowling speed, fielding actions, ' +
  'player emotions, crowd reactions, or match conditions. ' +
  'If a fact is not present in the supplied data, do not mention it. ' +
  'Do not alter numerical values. Return only the required structured JSON response.';

export const BATCH_COMMENTARY_JSON_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          seq: { type: 'INTEGER', description: 'Exact ball seq from input' },
          commentary: {
            type: 'STRING',
            description: 'Concise factual 1-2 sentence commentary for this single delivery only',
          },
        },
        required: ['seq', 'commentary'],
      },
    },
  },
  required: ['items'],
};
