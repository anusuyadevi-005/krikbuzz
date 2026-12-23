import {
  Activity,
  MessageSquare,
  Target,
  Trophy,
} from 'lucide-react';

/**
 * Shared navigation metadata for Krikbuzz Live sections.
 * Live Match is active in Phase 3; other modules remain clearly marked as unimplemented.
 */
export const PLANNED_FEATURES = [
  {
    id: 'live-match',
    title: 'Live Match',
    path: '/live-match',
    icon: Activity,
    phase: 'Phase 3',
    implemented: true,
    statusLabel: 'Live (Native WebSocket)',
    summary:
      'Always-live simulated T20 match (ID: demo) streamed over native WebSocket (/ws) with race-safe replay, deduplication, and full scorecards.',
    endpoints: [
      'GET /api/matches',
      'GET /api/matches/:id',
      'GET /api/matches/:id/balls?since=seq',
      'WS /ws?matchId=demo&since=seq',
      'POST /api/matches/:id/simulate',
    ],
  },
  {
    id: 'predictions',
    title: 'Predictions',
    path: '/predictions',
    icon: Target,
    phase: 'Phase 5',
    implemented: false,
    statusLabel: 'Not Implemented',
    summary:
      'Next-over fan predictions with server-side locking, unique-per-over enforcement, and automatic post-over scoring.',
    endpoints: ['POST /api/matches/:id/predictions'],
  },
  {
    id: 'leaderboard',
    title: 'Leaderboard',
    path: '/leaderboard',
    icon: Trophy,
    phase: 'Phase 5',
    implemented: false,
    statusLabel: 'Not Implemented',
    summary:
      'Live ranked fan standings updated automatically as predictions are scored after each completed over.',
    endpoints: ['GET /api/matches/:id/leaderboard'],
  },
  {
    id: 'fan-chat',
    title: 'Fan Chat',
    path: '/fan-chat',
    icon: MessageSquare,
    phase: 'Phase 6',
    implemented: false,
    statusLabel: 'Not Implemented',
    summary:
      'Real-time moderated match chat enforcing a 5 messages / 10s rate limit and AI moderation that rejects abuse with HTTP 422.',
    endpoints: ['POST /api/matches/:id/chat', 'POST /api/matches/:id/ask'],
  },
];
