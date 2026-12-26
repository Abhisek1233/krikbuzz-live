import { useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { IconChevronDown, IconMic, IconSearch } from '../lib/icons.jsx';

const SUGGESTIONS = [
  'Who is top scorer?',
  'What is the run rate?',
  'How was the last over?',
  'Who has the most wickets?',
  'Current partnership?',
  'Total boundaries hit?',
];

/**
 * Ask the Match panel (intent-only verified stats).
 * Includes expandable "Show the balls" evidence and optional voice input
 * (hidden gracefully when SpeechRecognition is unsupported).
 */
export function AskPanel({ matchId, isAuthenticated, onRequireAuth }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState(null);
  const [history, setHistory] = useState([]);
  const [expandedId, setExpandedId] = useState(null);

  const speechSupported = useMemo(
    () =>
      typeof window !== 'undefined' &&
      Boolean(window.SpeechRecognition || window.webkitSpeechRecognition),
    []
  );

  async function submitQuestion(text) {
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }
    const clean = text.trim();
    if (clean.length < 2 || loading) return;

    setLoading(true);
    setError(null);
    try {
      const res = await api.askMatch(matchId, clean);
      const entry = {
        id: Date.now(),
        question: clean,
        ...res,
      };
      setHistory((prev) => [entry, ...prev.slice(0, 9)]);
      setQuestion('');
      setExpandedId(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function handleVoice() {
    if (!speechSupported || listening) return;
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new Recognition();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    setListening(true);
    setError(null);

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript ?? '';
      if (transcript) {
        setQuestion(transcript);
      }
    };
    recognition.onerror = () => {
      setError('Voice input could not capture audio. Please type your question.');
    };
    recognition.onend = () => {
      setListening(false);
    };
    recognition.start();
  }

  return (
    <div className="space-y-4">
      <section className="glass-inset rounded-2xl p-4" aria-label="Ask the match">
        <h2 className="font-score text-xl font-bold text-ink">Ask the match</h2>
        <p className="mt-0.5 text-xs text-grey">
          Every number is computed directly from stored deliveries, never estimated.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion(question);
          }}
          className="mt-3 flex gap-2"
        >
          <label htmlFor="ask-input" className="visually-hidden">
            Ask a question about this match
          </label>
          <input
            id="ask-input"
            type="text"
            maxLength={240}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about score, run rate, top scorer..."
            className="min-h-[44px] flex-1 rounded-2xl border border-line bg-white/85 px-3.5 text-sm text-ink placeholder:text-grey/75"
          />
          {speechSupported && (
            <button
              type="button"
              onClick={handleVoice}
              aria-label={listening ? 'Listening for question' : 'Ask using voice'}
              aria-pressed={listening}
              className={`glass-control inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-2xl border ${
                listening
                  ? 'border-brick bg-brick text-white'
                  : 'border-line bg-white/80 text-ink hover:border-blue'
              }`}
            >
              <IconMic />
            </button>
          )}
          <button
            type="submit"
            disabled={loading}
            aria-label="Submit question"
            className="glass-control inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-2xl bg-blue px-4 text-sm font-semibold text-white hover:bg-ink disabled:opacity-60"
          >
            <IconSearch />
            <span>{loading ? '...' : 'Ask'}</span>
          </button>
        </form>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => submitQuestion(s)}
              className="glass-control min-h-[36px] rounded-full border border-line bg-white/75 px-3 py-1 text-xs font-medium text-ink hover:border-blue hover:bg-sky/60"
            >
              {s}
            </button>
          ))}
        </div>

        {!isAuthenticated && (
          <p className="mt-3 text-xs text-grey">
            <button
              type="button"
              onClick={onRequireAuth}
              className="font-semibold text-blue underline underline-offset-2"
            >
              Sign in
            </button>{' '}
            to ask live questions from the ball database.
          </p>
        )}

        {error && (
          <p role="alert" className="mt-3 rounded-xl bg-brick/10 px-3 py-2 text-xs font-semibold text-brick">
            {error}
          </p>
        )}
      </section>

      {history.length === 0 ? (
        <div className="glass-inset rounded-2xl p-6 text-center">
          <p className="text-sm font-semibold text-ink">Ask your first stat question</p>
          <p className="mt-1 text-xs text-grey">
            Try a quick question above or check any player&apos;s runs and wickets.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {history.map((item) => {
            const expanded = expandedId === item.id;
            const hasBalls = item.balls && item.balls.length > 0;
            return (
              <article key={item.id} className="glass-inset rounded-2xl p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-semibold text-grey">{item.question}</p>
                  <span className="shrink-0 rounded-md bg-sky px-2 py-0.5 text-[11px] font-semibold text-blue">
                    {item.intent}
                  </span>
                </div>
                <p className="mt-1.5 text-sm font-semibold leading-snug text-ink">{item.answer}</p>

                {hasBalls && (
                  <div className="mt-2.5 border-t border-line/70 pt-2">
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => setExpandedId(expanded ? null : item.id)}
                      className="inline-flex min-h-[36px] items-center gap-1 text-xs font-semibold text-blue hover:text-ink"
                    >
                      <span>{expanded ? 'Hide balls' : `Show the balls (${item.balls.length})`}</span>
                      <IconChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${
                          expanded ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {expanded && (
                      <ol className="mt-2 divide-y divide-line/60 rounded-xl bg-white/75 px-3">
                        {item.balls.map((b) => (
                          <li
                            key={b.seq}
                            className="flex items-center justify-between gap-2 py-2 text-xs tabular-nums"
                          >
                            <span className="text-grey">
                              {Math.max(0, b.over - 1)}.{b.ball} · {b.bowler} to {b.batter}
                            </span>
                            <span
                              className={`font-score text-sm font-bold ${
                                b.wicket
                                  ? 'text-brick'
                                  : b.runs.bat === 4
                                    ? 'text-blue'
                                    : b.runs.bat === 6
                                      ? 'text-ink'
                                      : 'text-grey'
                              }`}
                            >
                              {b.wicket
                                ? 'W'
                                : b.extraType
                                  ? `${b.runs.extra + b.runs.bat} ${b.extraType}`
                                  : `${b.runs.bat} run${b.runs.bat === 1 ? '' : 's'}`}
                            </span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
