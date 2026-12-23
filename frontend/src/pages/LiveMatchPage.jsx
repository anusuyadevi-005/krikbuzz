import { useState } from 'react';
import { AlertTriangle, Loader2, RefreshCw, WifiOff } from 'lucide-react';
import AskMatchPanel from '../components/match/AskMatchPanel.jsx';
import BallFeed from '../components/match/BallFeed.jsx';
import FanChatPanel from '../components/match/FanChatPanel.jsx';
import InningsInsightsCard from '../components/match/InningsInsightsCard.jsx';
import MatchHeader from '../components/match/MatchHeader.jsx';
import PredictionPanel from '../components/match/PredictionPanel.jsx';
import ScoreboardCard from '../components/match/ScoreboardCard.jsx';
import ScorecardTables from '../components/match/ScorecardTables.jsx';
import WicketAlertsToggle from '../components/match/WicketAlertsToggle.jsx';
import { useMatchWebSocket } from '../hooks/useMatchWebSocket.js';

export default function LiveMatchPage() {
  const {
    snapshot,
    loading,
    error,
    connectionState,
    lastUpdated,
    lastBallSeq,
    historyLoading,
    predictionWindowEvent,
    lastOverResult,
    incomingChatEvent,
    removedChatEvent,
    wsReconnectCount,
    latestInningsSummary,
    isOfflineSnapshot,
    offlineSyncedAt,
    loadFullHistory,
    refresh,
  } = useMatchWebSocket('demo');

  const [activeTab, setActiveTab] = useState('feed'); // 'feed' | 'scorecard' | 'innings1' | 'chat'

  if (loading && !snapshot) {
    return (
      <div
        className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-ink-muted"
        role="status"
        aria-live="polite"
      >
        <Loader2 className="h-7 w-7 animate-spin text-accent" aria-hidden="true" />
        <p className="text-sm font-medium">Loading live match snapshot…</p>
      </div>
    );
  }

  if (error && !snapshot) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-danger/30 bg-surface p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-danger-soft text-danger ring-1 ring-danger/30">
          <AlertTriangle className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-xl font-bold text-ink">Match feed unavailable</h1>
        <p className="mt-2 text-sm text-ink-muted">{error}</p>
        <p className="mt-2 text-xs text-ink-dim">
          Ensure MongoDB is configured in <code>backend/.env</code> and the backend
          server is running so the WebSocket hub and demo simulator are active.
        </p>
        <button
          type="button"
          onClick={refresh}
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-canvas transition-colors hover:bg-accent-hover"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Retry
        </button>
      </div>
    );
  }

  if (!snapshot?.match) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-border-subtle bg-surface p-8 text-center text-sm text-ink-muted">
        No live match data is available yet.
      </div>
    );
  }

  const { match, inningsStats, previousInningsStats, recentBalls } = snapshot;
  const isOffline = connectionState === 'offline' || isOfflineSnapshot;
  const isStale = isOffline || connectionState === 'reconnecting' || connectionState === 'error';

  return (
    <div className="animate-fade-up space-y-6">
      {isStale && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warning/35 bg-warning-soft px-4 py-2.5 text-xs text-warning"
        >
          <span className="inline-flex items-center gap-2">
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {isOfflineSnapshot
                ? `Offline — Last synced ${offlineSyncedAt ? new Date(offlineSyncedAt).toLocaleString() : 'earlier'}. Cached public scorecard shown (not live).`
                : connectionState === 'offline'
                  ? 'You appear to be offline. Live actions are disabled until reconnected.'
                  : 'Reconnecting to the live WebSocket stream. Last known scoreboard remains visible until replay completes.'}
            </span>
          </span>
          {!isOfflineSnapshot && lastUpdated && (
            <span className="font-mono text-[11px] opacity-90">
              Last update: {lastUpdated.toLocaleTimeString()}
            </span>
          )}
        </div>
      )}

      <MatchHeader
        match={match}
        connectionState={connectionState}
        lastUpdated={lastUpdated}
        onRefresh={refresh}
      />

      <div className="flex flex-wrap items-center justify-end">
        <WicketAlertsToggle matchId="demo" />
      </div>

      <ScoreboardCard match={match} recentBalls={recentBalls} />

      <PredictionPanel
        matchId="demo"
        predictionWindowEvent={predictionWindowEvent}
        lastOverResult={lastOverResult}
        isOffline={isOffline}
      />

      <InningsInsightsCard
        matchId="demo"
        latestInningsSummary={latestInningsSummary}
      />

      <AskMatchPanel matchId="demo" isOffline={isOffline} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Match details">
            {[
              { id: 'feed', label: 'Ball-by-Ball' },
              { id: 'scorecard', label: `Scorecard (Inn ${match.innings})` },
              ...(previousInningsStats
                ? [{ id: 'innings1', label: `1st Innings (${previousInningsStats.battingTeam})` }]
                : []),
              { id: 'chat', label: 'Fan Chat', mobileOnly: true },
            ].map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                    tab.mobileOnly ? 'xl:hidden ' : ''
                  }${
                    isActive
                      ? 'bg-accent text-canvas'
                      : 'border border-border-subtle bg-surface text-ink-muted hover:border-border-strong hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {activeTab === 'feed' && (
            <BallFeed
              balls={recentBalls}
              highlightSeq={lastBallSeq}
              onLoadHistory={loadFullHistory}
              historyLoading={historyLoading}
            />
          )}

          {activeTab === 'scorecard' && (
            <ScorecardTables
              inningsStats={inningsStats}
              label={`Innings ${match.innings}`}
            />
          )}

          {activeTab === 'innings1' && previousInningsStats && (
            <ScorecardTables
              inningsStats={previousInningsStats}
              label="1st Innings Completed"
            />
          )}

          {activeTab === 'chat' && (
            <div className="xl:hidden">
              <FanChatPanel
                matchId="demo"
                connectionState={connectionState}
                incomingChatEvent={incomingChatEvent}
                removedChatEvent={removedChatEvent}
                wsReconnectCount={wsReconnectCount}
              />
            </div>
          )}
        </div>

        {/* Desktop sidebar Fan Chat */}
        <aside className="hidden xl:block">
          <div className="sticky top-20">
            <FanChatPanel
              matchId="demo"
              connectionState={connectionState}
              incomingChatEvent={incomingChatEvent}
              removedChatEvent={removedChatEvent}
              wsReconnectCount={wsReconnectCount}
            />
          </div>
        </aside>
      </div>
    </div>
  );
}
