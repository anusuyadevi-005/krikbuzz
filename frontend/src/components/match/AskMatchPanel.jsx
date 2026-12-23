import { useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  LogIn,
  Send,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { askMatchQuestion } from '../../services/aiService.js';

const SUGGESTED_QUESTIONS = [
  'Who is the top scorer?',
  'What is the current run rate?',
  'What happened in the last over?',
  'Who has taken the most wickets?',
  'How many runs are needed to win?',
  'Summarize the current innings.',
];

/**
 * Grounded AI Match Assistant ("Ask the Match").
 * Answers are rendered strictly as plain text and pinned to the `asOfSeq` snapshot
 * captured when the question was asked (never silently mutated as the match progresses).
 */
export default function AskMatchPanel({ matchId = 'demo' }) {
  const { isAuthenticated } = useAuth();

  const [question, setQuestion] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [history, setHistory] = useState([]);

  async function submitQuestion(rawQuestion) {
    const q = (rawQuestion ?? question).trim();
    if (!q || submitting || !isAuthenticated) return;

    setSubmitting(true);
    setError('');

    try {
      const { data } = await askMatchQuestion(matchId, q);
      setQuestion('');
      setHistory((prev) => [
        {
          id: `${Date.now()}-${Math.random()}`,
          question: q,
          answer: data.answer,
          grounded: Boolean(data.grounded),
          source: data.source,
          asOfSeq: data.asOfSeq,
          matchCycle: data.matchCycle,
          innings: data.innings,
          timestamp: new Date(),
        },
        ...prev.slice(0, 14),
      ]);
    } catch (err) {
      setError(err.message || 'Unable to answer right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    submitQuestion();
  }

  return (
    <section
      aria-labelledby="ask-match-heading"
      className="rounded-3xl border border-border-subtle bg-surface p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-accent ring-1 ring-accent/30">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 id="ask-match-heading" className="text-base font-bold text-ink">
              Ask the Match
            </h2>
            <p className="text-xs text-ink-muted">
              Grounded in committed MongoDB stats — refuses unsupported questions
            </p>
          </div>
        </div>
        <span className="rounded-full border border-accent/30 bg-accent-soft px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent">
          Read-Only RAG
        </span>
      </div>

      {/* Suggested questions */}
      <div className="mt-4 flex flex-wrap gap-2">
        {SUGGESTED_QUESTIONS.map((suggested) => (
          <button
            key={suggested}
            type="button"
            disabled={!isAuthenticated || submitting}
            onClick={() => submitQuestion(suggested)}
            className="rounded-full border border-border-strong bg-canvas px-3 py-1 text-xs font-medium text-ink-muted transition-colors hover:border-accent/60 hover:text-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            {suggested}
          </button>
        ))}
      </div>

      {/* Input form or login prompt */}
      {!isAuthenticated ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-canvas px-4 py-3 text-xs text-ink-muted">
          <span>Log in to ask grounded questions about the live match.</span>
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 font-semibold text-canvas hover:bg-accent-hover"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            Log in
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-2 sm:flex-row">
          <label htmlFor="ask-match-input" className="sr-only">
            Ask a question about the match
          </label>
          <input
            id="ask-match-input"
            type="text"
            maxLength={400}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={submitting}
            placeholder="e.g. Who has taken the most wickets so far?"
            className="flex-1 rounded-xl border border-border-strong bg-canvas px-4 py-2.5 text-sm text-ink placeholder:text-ink-dim focus:border-accent focus:outline-none disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={submitting || !question.trim()}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-canvas transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Checking…
              </>
            ) : (
              <>
                <Send className="h-4 w-4" aria-hidden="true" />
                Ask
              </>
            )}
          </button>
        </form>
      )}

      {error && (
        <div
          role="alert"
          className="mt-3 flex items-center gap-2 rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
        >
          <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Session Q&A history */}
      {history.length > 0 && (
        <div className="mt-5 space-y-3 border-t border-border-subtle pt-4">
          {history.map((item) => (
            <article
              key={item.id}
              className="rounded-2xl border border-border-subtle bg-canvas/80 p-4"
            >
              <p className="text-xs font-semibold text-ink-muted">Q: {item.question}</p>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ink">
                {item.answer}
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[10px] text-ink-dim">
                <span
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold uppercase ${
                    item.grounded
                      ? 'bg-accent-soft text-accent'
                      : 'bg-warning-soft text-warning'
                  }`}
                >
                  <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                  {item.grounded
                    ? item.source === 'ai'
                      ? 'Grounded · AI'
                      : 'Grounded · Verified Facts'
                    : 'Unsupported / Refused'}
                </span>
                <span className="font-mono">
                  As of seq #{item.asOfSeq} · Cycle #{item.matchCycle} · Inn {item.innings}
                </span>
                <span>{item.timestamp.toLocaleTimeString()}</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
