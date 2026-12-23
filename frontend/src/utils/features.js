import {
  Activity,
  MessageSquare,
  Target,
  Trophy,
} from 'lucide-react';

/**
 * Shared navigation metadata for planned Krikbuzz Live sections.
 * Clearly labeled as unimplemented in Phase 1.
 */
export const PLANNED_FEATURES = [
  {
    id: 'live-match',
    title: 'Live Match',
    path: '/live-match',
    icon: Activity,
    phase: 'Phase 3',
    statusLabel: 'Not Implemented',
    summary:
      'Always-live simulated match (ID: demo) with persistent deliveries, WebSocket streaming, ordered reconnection replay, and async AI commentary.',
    endpoints: [
      'GET /api/matches',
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
    phase: 'Phase 4',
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
    phase: 'Phase 4',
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
    phase: 'Phase 5',
    statusLabel: 'Not Implemented',
    summary:
      'Real-time moderated match chat enforcing a 5 messages / 10s rate limit and AI moderation that rejects abuse with HTTP 422.',
    endpoints: ['POST /api/matches/:id/chat', 'POST /api/matches/:id/ask'],
  },
];
