import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  LogIn,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  Sparkles,
  Volume2,
  VolumeX,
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

const VOICE_LANGUAGES = [
  { code: 'en-IN', label: 'English (India)' },
  { code: 'ta-IN', label: 'Tamil' },
  { code: 'hi-IN', label: 'Hindi' },
];

function getSpeechRecognitionCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

/**
 * Grounded AI Match Assistant ("Ask the Match") with optional Voice Input
 * (Web Speech API) and explicit opt-in Text-to-Speech answer playback.
 * Answers are rendered strictly as plain text and pinned to `asOfSeq`.
 */
export default function AskMatchPanel({ matchId = 'demo', isOffline = false }) {
  const { isAuthenticated } = useAuth();

  const [question, setQuestion] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [history, setHistory] = useState([]);

  // Voice input (Web Speech API) state
  const [speechSupported] = useState(() => Boolean(getSpeechRecognitionCtor()));
  const [voiceLang, setVoiceLang] = useState('en-IN');
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const recognitionRef = useRef(null);

  // Optional Text-to-Speech state (never auto-plays!)
  const [ttsSupported] = useState(
    () => typeof window !== 'undefined' && 'speechSynthesis' in window
  );
  const [speakingId, setSpeakingId] = useState(null);

  // Cleanup active speech recognition and synthesis on unmount.
  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  function stopListening() {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
    }
    setListening(false);
  }

  function startListening() {
    setVoiceError('');
    const SpeechRecognition = getSpeechRecognitionCtor();
    if (!SpeechRecognition) {
      setVoiceError('Voice recognition is not supported in this browser. Please type your question.');
      return;
    }

    if (listening) {
      stopListening();
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = voiceLang;
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setListening(true);
        setVoiceError('');
      };

      recognition.onresult = (event) => {
        let transcript = '';
        for (let i = 0; i < event.results.length; i += 1) {
          transcript += event.results[i][0]?.transcript || '';
        }
        // Populate editable input box so user can inspect/edit before submitting.
        setQuestion(transcript.trimStart().slice(0, 400));
      };

      recognition.onerror = (event) => {
        const code = event?.error;
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setVoiceError('Microphone permission denied. Allow microphone access or type your question.');
        } else if (code === 'no-speech') {
          setVoiceError('No speech detected. Try again closer to the microphone.');
        } else if (code === 'network') {
          setVoiceError('Voice recognition network error. Check your connection or type instead.');
        } else if (code !== 'aborted') {
          setVoiceError('Could not capture voice input. Please try again or type your question.');
        }
        setListening(false);
      };

      recognition.onend = () => {
        setListening(false);
        recognitionRef.current = null;
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setVoiceError('Unable to start microphone recognition. Please type your question.');
      setListening(false);
    }
  }

  function toggleSpeakAnswer(item) {
    if (!ttsSupported) return;
    if (speakingId === item.id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(item.answer);
    utterance.lang = voiceLang;
    utterance.onend = () => setSpeakingId(null);
    utterance.onerror = () => setSpeakingId(null);
    setSpeakingId(item.id);
    window.speechSynthesis.speak(utterance);
  }

  async function submitQuestion(rawQuestion) {
    const q = (rawQuestion ?? question).trim();
    if (!q || submitting || !isAuthenticated || isOffline) return;

    if (listening) {
      stopListening();
    }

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
              Grounded in committed MongoDB stats — supports typing &amp; optional voice input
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
            disabled={!isAuthenticated || submitting || isOffline}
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
        <div className="mt-4 space-y-2.5">
          <form onSubmit={handleSubmit} className="flex flex-col gap-2 sm:flex-row">
            <label htmlFor="ask-match-input" className="sr-only">
              Ask a question about the match
            </label>
            <input
              id="ask-match-input"
              type="text"
              maxLength={400}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              disabled={submitting || isOffline}
              placeholder={
                isOffline
                  ? 'Ask the Match is unavailable offline'
                  : listening
                    ? 'Listening… speak your cricket question'
                    : 'e.g. Who has taken the most wickets so far?'
              }
              className="flex-1 rounded-xl border border-border-strong bg-canvas px-4 py-2.5 text-sm text-ink placeholder:text-ink-dim focus:border-accent focus:outline-none disabled:opacity-60"
            />
            {speechSupported && (
              <button
                type="button"
                disabled={submitting || isOffline}
                onClick={startListening}
                aria-label={listening ? 'Stop voice recording' : 'Ask using voice'}
                aria-pressed={listening}
                className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  listening
                    ? 'border-danger/60 bg-danger-soft text-danger animate-pulse'
                    : 'border-border-strong bg-surface-elevated text-ink hover:border-accent/60 hover:text-accent'
                }`}
              >
                {listening ? (
                  <>
                    <MicOff className="h-4 w-4" aria-hidden="true" />
                    <span className="sm:hidden">Stop</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4" aria-hidden="true" />
                    <span className="sm:hidden">Voice</span>
                  </>
                )}
              </button>
            )}
            <button
              type="submit"
              disabled={submitting || isOffline || !question.trim()}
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

          {/* Voice controls & privacy disclosure */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-dim">
            {speechSupported ? (
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="voice-lang-select" className="text-ink-muted">
                  Voice language:
                </label>
                <select
                  id="voice-lang-select"
                  value={voiceLang}
                  onChange={(e) => setVoiceLang(e.target.value)}
                  disabled={listening || isOffline}
                  className="rounded-lg border border-border-subtle bg-canvas px-2 py-1 text-[11px] text-ink focus:border-accent focus:outline-none disabled:opacity-60"
                >
                  {VOICE_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.label}
                    </option>
                  ))}
                </select>
                {listening && (
                  <span role="status" aria-live="polite" className="font-semibold text-danger">
                    ● Listening — review text before sending
                  </span>
                )}
              </div>
            ) : (
              <span>Voice input is not supported in this browser; text input remains available.</span>
            )}
            {speechSupported && (
              <span>
                Browser speech recognition may send audio to your browser&apos;s external speech service.
              </span>
            )}
          </div>
        </div>
      )}

      {voiceError && (
        <div
          role="alert"
          className="mt-3 flex items-center gap-2 rounded-xl border border-warning/35 bg-warning-soft px-3.5 py-2 text-xs text-warning"
        >
          <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{voiceError}</span>
        </div>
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
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[10px] text-ink-dim">
                <div className="flex flex-wrap items-center gap-2">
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

                {ttsSupported && (
                  <button
                    type="button"
                    onClick={() => toggleSpeakAnswer(item)}
                    className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-surface px-2 py-1 text-[10px] font-semibold text-ink-muted transition-colors hover:border-accent/50 hover:text-accent"
                  >
                    {speakingId === item.id ? (
                      <>
                        <VolumeX className="h-3 w-3 text-danger" aria-hidden="true" />
                        Stop
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3 w-3" aria-hidden="true" />
                        Listen
                      </>
                    )}
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
