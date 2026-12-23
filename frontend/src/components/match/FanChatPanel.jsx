import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  Info,
  Loader2,
  LogIn,
  MessageSquare,
  Send,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { fetchChatHistory, sendChatMessage } from '../../services/chatService.js';

const MAX_LENGTH = 500;
const MAX_DOM_MESSAGES = 120;

function getInitials(name = '?') {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || '?';
}

function mergeMessages(existing, incoming) {
  const map = new Map();
  for (const m of existing) map.set(m.chatSeq, m);
  for (const m of incoming) map.set(m.chatSeq, m);
  const sorted = Array.from(map.values()).sort((a, b) => a.chatSeq - b.chatSeq);
  return sorted.length > MAX_DOM_MESSAGES
    ? sorted.slice(sorted.length - MAX_DOM_MESSAGES)
    : sorted;
}

/**
 * Real-time moderated fan chat panel sharing the existing WebSocket connection.
 * Renders all messages strictly as plain text (never dangerouslySetInnerHTML).
 */
export default function FanChatPanel({
  matchId = 'demo',
  connectionState = 'connecting',
  incomingChatEvent,
  removedChatEvent,
  wsReconnectCount = 0,
}) {
  const { isAuthenticated } = useAuth();

  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [nextBefore, setNextBefore] = useState(null);

  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type: 'error'|'warning'|'success', message }
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [showGuidelines, setShowGuidelines] = useState(false);
  const [hasUnreadBelow, setHasUnreadBelow] = useState(false);

  const listRef = useRef(null);
  const lastChatSeqRef = useRef(0);
  const nearBottomRef = useRef(true);

  const scrollToBottom = useCallback((force = false) => {
    const el = listRef.current;
    if (!el) return;
    if (force || nearBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      setHasUnreadBelow(false);
    } else {
      setHasUnreadBelow(true);
    }
  }, []);

  const handleScroll = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isNear = distance < 80;
    nearBottomRef.current = isNear;
    if (isNear) {
      setHasUnreadBelow(false);
    }
  }, []);

  // Initial load of approved public chat history.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data } = await fetchChatHistory(matchId, { limit: 50 });
        if (!active) return;
        const list = data?.messages || [];
        setMessages((prev) => mergeMessages(list, prev));
        setHasMoreOlder(Boolean(data?.pagination?.hasMore));
        setNextBefore(data?.pagination?.nextBefore ?? null);
        if (list.length > 0) {
          lastChatSeqRef.current = Math.max(
            lastChatSeqRef.current,
            list[list.length - 1].chatSeq
          );
        }
        setTimeout(() => scrollToBottom(true), 30);
      } catch {
        // Keep empty state cleanly on transient failure
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [matchId, scrollToBottom]);

  // Recover missed chat messages automatically after WebSocket reconnects.
  useEffect(() => {
    if (wsReconnectCount <= 1) return;
    let active = true;
    fetchChatHistory(matchId, { since: lastChatSeqRef.current, limit: 100 })
      .then(({ data }) => {
        if (!active) return;
        const missed = data?.messages || [];
        if (missed.length > 0) {
          setMessages((prev) => mergeMessages(prev, missed));
          lastChatSeqRef.current = Math.max(
            lastChatSeqRef.current,
            missed[missed.length - 1].chatSeq
          );
          scrollToBottom(false);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [matchId, wsReconnectCount, scrollToBottom]);

  // Handle incoming live chat events from shared WebSocket.
  useEffect(() => {
    if (!incomingChatEvent || !Number.isSafeInteger(incomingChatEvent.chatSeq)) return;
    setMessages((prev) => mergeMessages(prev, [incomingChatEvent]));
    if (incomingChatEvent.chatSeq > lastChatSeqRef.current) {
      lastChatSeqRef.current = incomingChatEvent.chatSeq;
    }
    requestAnimationFrame(() => scrollToBottom(false));
  }, [incomingChatEvent, scrollToBottom]);

  // Handle admin soft-removal events.
  useEffect(() => {
    if (!removedChatEvent?.messageId) return;
    setMessages((prev) => prev.filter((m) => m.id !== removedChatEvent.messageId));
  }, [removedChatEvent]);

  // Rate-limit countdown ticker.
  useEffect(() => {
    if (cooldownSeconds <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldownSeconds((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  async function handleLoadOlder() {
    if (!nextBefore || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const { data } = await fetchChatHistory(matchId, {
        before: nextBefore,
        limit: 50,
      });
      const older = data?.messages || [];
      setMessages((prev) => mergeMessages(older, prev));
      setHasMoreOlder(Boolean(data?.pagination?.hasMore));
      setNextBefore(data?.pagination?.nextBefore ?? null);
    } catch {
      // Ignore transient error
    } finally {
      setLoadingOlder(false);
    }
  }

  async function handleSend(event) {
    event?.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending || cooldownSeconds > 0 || connectionState === 'offline') {
      return;
    }

    setSending(true);
    setFeedback(null);

    try {
      const { data } = await sendChatMessage(matchId, trimmed);
      setText('');
      if (data?.message) {
        setMessages((prev) => mergeMessages(prev, [data.message]));
        if (data.message.chatSeq > lastChatSeqRef.current) {
          lastChatSeqRef.current = data.message.chatSeq;
        }
        requestAnimationFrame(() => scrollToBottom(true));
      }
      setFeedback({ type: 'success', message: 'Message sent!' });
      setTimeout(() => {
        setFeedback((curr) => (curr?.type === 'success' ? null : curr));
      }, 2000);
    } catch (err) {
      if (err.status === 429) {
        const retryMs = err.data?.retryAfterMs ?? 5000;
        const seconds = Math.max(1, Math.ceil(retryMs / 1000));
        setCooldownSeconds(seconds);
        setFeedback({
          type: 'warning',
          message: `Slow down! You can send up to 5 messages every 10 seconds. Try again in ${seconds}s.`,
        });
      } else if (err.status === 422) {
        setFeedback({
          type: 'warning',
          message:
            err.message ||
            'Your message does not meet community guidelines. Please edit and try again.',
        });
      } else if (err.status === 503) {
        setFeedback({
          type: 'error',
          message:
            err.message ||
            'Moderation service is temporarily unavailable. Please try again later.',
        });
      } else {
        setFeedback({
          type: 'error',
          message: err.message || 'Unable to send message.',
        });
      }
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      handleSend();
    }
  }

  const isOffline = connectionState === 'offline';

  return (
    <section
      aria-labelledby="fan-chat-heading"
      className="flex h-[540px] flex-col overflow-hidden rounded-3xl border border-border-subtle bg-surface"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-5 py-3.5">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5 text-accent" aria-hidden="true" />
          <div>
            <h2 id="fan-chat-heading" className="text-sm font-bold text-ink">
              Fan Chat
            </h2>
            <p className="text-[10px] font-medium uppercase tracking-wider text-ink-dim">
              {connectionState === 'live'
                ? 'Live · AI Moderated'
                : connectionState === 'offline'
                  ? 'Offline · Read only'
                  : `${connectionState} · AI Moderated`}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowGuidelines((prev) => !prev)}
          className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-canvas px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:border-accent/50 hover:text-accent"
          aria-expanded={showGuidelines}
        >
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
          Guidelines
        </button>
      </div>

      {showGuidelines && (
        <div className="border-b border-border-subtle bg-canvas/80 px-5 py-3 text-xs leading-relaxed text-ink-muted">
          <p className="font-semibold text-ink">Community Guidelines</p>
          <p className="mt-1">
            Respectful cricket banter, multilingual messages, and performance critiques are
            welcome. Harassment, hate speech, threats, spam, and personal abuse are blocked
            by AI moderation (HTTP 422). Limit: 5 messages per 10 seconds.
          </p>
        </div>
      )}

      {/* Message list */}
      <div
        ref={listRef}
        onScroll={handleScroll}
        className="relative flex-1 space-y-3 overflow-y-auto px-4 py-4"
        aria-live="polite"
        aria-relevant="additions"
      >
        {hasMoreOlder && (
          <div className="text-center">
            <button
              type="button"
              onClick={handleLoadOlder}
              disabled={loadingOlder}
              className="rounded-lg border border-border-strong bg-canvas px-3 py-1 text-[11px] font-semibold text-ink-muted hover:border-accent/50 hover:text-accent disabled:opacity-60"
            >
              {loadingOlder ? 'Loading older messages…' : 'Load older messages'}
            </button>
          </div>
        )}

        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-xs text-ink-muted">
            <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />
            Loading chat history…
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center text-xs text-ink-dim">
            <MessageSquare className="mb-2 h-7 w-7 opacity-50" aria-hidden="true" />
            <p>No messages yet.</p>
            <p className="mt-1">Be the first fan to cheer on the match!</p>
          </div>
        ) : (
          messages.map((msg) => {
            const isAdmin = msg.sender?.role === 'admin';
            return (
              <article key={msg.id || msg.chatSeq} className="flex items-start gap-2.5">
                <span
                  aria-hidden="true"
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[11px] font-bold ${
                    isAdmin
                      ? 'bg-danger-soft text-danger ring-1 ring-danger/30'
                      : 'bg-accent-soft text-accent ring-1 ring-accent/25'
                  }`}
                >
                  {getInitials(msg.sender?.name)}
                </span>

                <div className="min-w-0 flex-1 rounded-2xl border border-border-subtle bg-canvas/80 px-3.5 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-ink">
                        {msg.sender?.name || 'Fan'}
                      </span>
                      {isAdmin && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-danger-soft px-1.5 py-0.5 text-[9px] font-bold uppercase text-danger">
                          <ShieldCheck className="h-2.5 w-2.5" aria-hidden="true" />
                          Admin
                        </span>
                      )}
                    </div>
                    <time className="font-mono text-[10px] text-ink-dim">
                      {msg.createdAt ? new Date(msg.createdAt).toLocaleTimeString() : ''}
                    </time>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink-muted">
                    {msg.text}
                  </p>
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* Unread indicator when reading older messages */}
      {hasUnreadBelow && (
        <div className="flex justify-center border-t border-border-subtle bg-canvas/60 py-1.5">
          <button
            type="button"
            onClick={() => scrollToBottom(true)}
            className="inline-flex items-center gap-1 rounded-full bg-accent px-3 py-1 text-[11px] font-bold text-canvas"
          >
            <ArrowDown className="h-3 w-3" aria-hidden="true" />
            New messages
          </button>
        </div>
      )}

      {/* Composer */}
      <div className="border-t border-border-subtle bg-canvas/40 p-3.5">
        {feedback && (
          <div
            role={feedback.type === 'success' ? 'status' : 'alert'}
            className={`mb-2.5 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
              feedback.type === 'success'
                ? 'border-accent/30 bg-accent-soft text-accent'
                : feedback.type === 'warning'
                  ? 'border-warning/35 bg-warning-soft text-warning'
                  : 'border-danger/35 bg-danger-soft text-danger'
            }`}
          >
            {feedback.type !== 'success' && (
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{feedback.message}</span>
          </div>
        )}

        {!isAuthenticated ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-subtle bg-surface px-3.5 py-2.5 text-xs text-ink-muted">
            <span>Sign in to join the moderated live fan chat.</span>
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 font-semibold text-canvas hover:bg-accent-hover"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              Log in
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSend} className="space-y-2">
            {isOffline && (
              <p className="inline-flex items-center gap-1.5 text-[11px] text-danger">
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                Offline — reconnecting before sending messages.
              </p>
            )}

            <div className="flex items-end gap-2">
              <label htmlFor="fan-chat-input" className="sr-only">
                Chat message
              </label>
              <textarea
                id="fan-chat-input"
                rows={2}
                maxLength={MAX_LENGTH}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={sending || isOffline}
                placeholder="Share your cricket thoughts… (Enter to send, Shift+Enter for newline)"
                className="flex-1 resize-none rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-dim focus:border-accent focus:outline-none disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={sending || isOffline || cooldownSeconds > 0 || !text.trim()}
                aria-label="Send message"
                className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-bold text-canvas transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                {sending ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : cooldownSeconds > 0 ? (
                  `${cooldownSeconds}s`
                ) : (
                  <Send className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>

            <div className="flex items-center justify-between text-[10px] text-ink-dim">
              <span>
                {sending
                  ? 'Checking message with AI moderation…'
                  : '5 messages / 10s limit · Enter sends'}
              </span>
              <span className={text.length > MAX_LENGTH * 0.9 ? 'text-warning' : ''}>
                {text.length} / {MAX_LENGTH}
              </span>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
