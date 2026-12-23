import FanChatPanel from '../components/match/FanChatPanel.jsx';
import { useMatchWebSocket } from '../hooks/useMatchWebSocket.js';

export default function FanChatPage() {
  const {
    connectionState,
    incomingChatEvent,
    removedChatEvent,
    wsReconnectCount,
  } = useMatchWebSocket('demo');

  return (
    <div className="animate-fade-up mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
          Live Fan Chat
        </h1>
        <p className="mt-1 text-sm text-ink-muted">
          Public read access · Authenticated sending with AI moderation and a 5 messages / 10s rate limit.
        </p>
      </div>

      <FanChatPanel
        matchId="demo"
        connectionState={connectionState}
        incomingChatEvent={incomingChatEvent}
        removedChatEvent={removedChatEvent}
        wsReconnectCount={wsReconnectCount}
      />
    </div>
  );
}
