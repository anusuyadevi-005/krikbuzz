import {
  Activity,
  MessageSquare,
  Target,
  Trophy,
} from 'lucide-react';

/**
 * Shared navigation metadata for Krikbuzz Live sections.
 * Live Match, Predictions, and Leaderboard are active in Phase 5.
 */
export const PLANNED_FEATURES = [
  {
    id: 'live-match',
    title: 'Live Match',
    path: '/live-match',
    icon: Activity,
    phase: 'Phase 4',
    implemented: true,
    statusLabel: 'Live (Native WebSocket)',
    summary:
      'Always-live simulated T20 match (ID: demo) streamed over native WebSocket (/ws) with race-safe replay, next-over prediction panel, and full scorecards.',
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
    implemented: true,
    statusLabel: 'Active (Auto-Settled)',
    summary:
      'Next-over fan predictions (0-5, 6-10, 11+) with server-side locking, unique-per-over enforcement, automatic scoring (10/3/0), and personal history.',
    endpoints: [
      'GET /api/matches/:id/prediction-window',
      'POST /api/matches/:id/predictions',
      'GET /api/matches/:id/predictions/me',
    ],
  },
  {
    id: 'leaderboard',
    title: 'Leaderboard',
    path: '/leaderboard',
    icon: Trophy,
    phase: 'Phase 5',
    implemented: true,
    statusLabel: 'Live (WebSocket Sync)',
    summary:
      'Live ranked fan standings updated automatically after each over settles, with cycle and all-time views and deterministic tie-breaking.',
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
