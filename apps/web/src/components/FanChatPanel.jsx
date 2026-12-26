import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { IconSend } from '../lib/icons.jsx';

/**
 * Live persisted Fan Chat panel.
 * Renders all message bodies strictly as plain text (XSS-safe).
 * Handles 429 rate limits with live countdown and 422 moderation errors.
 */
export function FanChatPanel({
  matchId,
  messages,
  setMessages,
  isAuthenticated,
  onRequireAuth,
}) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const [cooldown, setCooldown] = useState(0);
  const endRef = useRef(null);
  const initialCountRef = useRef(messages.length);

  useEffect(() => {
    // Only auto-scroll on newly arriving messages so initial mount never jumps mobile viewports
    if (messages.length > initialCountRef.current) {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    initialCountRef.current = messages.length;
  }, [messages.length]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function handleSend(e) {
    e.preventDefault();
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }
    const text = draft.trim();
    if (!text || sending || cooldown > 0) return;

    setSending(true);
    setError(null);
    try {
      const res = await api.sendChat(matchId, text);
      setMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev.slice(-99), res.message]
      );
      setDraft('');
    } catch (err) {
      if (err.status === 429) {
        const wait = Number(err.data?.retryAfter) || 5;
        setCooldown(wait);
        setError(`Too fast. Try again in ${wait} s`);
      } else {
        setError(err.message);
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <section
      aria-label="Fan chat"
      className="glass-panel flex h-full min-h-[19rem] flex-col rounded-3xl p-4 lg:min-h-[26rem] lg:max-h-[calc(100dvh-7.5rem)] lg:sticky lg:top-[5.25rem]"
    >
      <div className="mb-3 flex items-center justify-between border-b border-line/80 pb-2.5">
        <h2 className="font-score text-xl font-bold tracking-tight text-ink">Fan chat</h2>
        <span className="text-xs font-medium text-grey tabular-nums">
          {messages.length} msg{messages.length === 1 ? '' : 's'}
        </span>
      </div>

      <div className="glass-scroll flex-1 space-y-2.5 overflow-y-auto pr-1">
        {messages.length === 0 ? (
          <div className="glass-inset rounded-2xl p-5 text-center">
            <p className="text-sm font-semibold text-ink">No messages yet</p>
            <p className="mt-1 text-xs text-grey">Call a boundary, wicket, or match finish.</p>
          </div>
        ) : (
          messages.map((msg) => {
            const initials = (msg.userName || 'F')
              .split(/\s+/)
              .slice(0, 2)
              .map((part) => part[0]?.toUpperCase() || '')
              .join('');
            return (
              <article key={msg.id} className="glass-inset flex items-start gap-2.5 rounded-2xl px-3 py-2.5">
                <span
                  aria-hidden="true"
                  className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-score text-xs font-bold ${
                    msg.userRole === 'admin'
                      ? 'bg-brick text-white'
                      : 'bg-sky text-blue border border-blue/15'
                  }`}
                >
                  {initials}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-xs font-bold text-ink">
                      {msg.userName}
                      {msg.userRole === 'admin' && (
                        <span className="ml-1.5 rounded bg-sky px-1.5 py-0.5 text-[10px] font-semibold text-blue">
                          Referee
                        </span>
                      )}
                    </span>
                    <time
                      dateTime={msg.createdAt}
                      className="shrink-0 text-[11px] text-grey tabular-nums"
                    >
                      {new Date(msg.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </time>
                  </div>
                  {/* Rendered strictly as plain text */}
                  <p className="mt-0.5 break-words text-sm leading-snug text-ink">{msg.body}</p>
                </div>
              </article>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      <form onSubmit={handleSend} className="mt-3 space-y-2 border-t border-line/80 pt-3">
        {error && (
          <p role="alert" className="rounded-xl bg-brick/10 px-3 py-1.5 text-xs font-semibold text-brick">
            {cooldown > 0 ? `Too fast. Try again in ${cooldown} s` : error}
          </p>
        )}

        {!isAuthenticated ? (
          <button
            type="button"
            onClick={onRequireAuth}
            className="glass-control min-h-[44px] w-full rounded-2xl bg-blue px-4 py-2 text-sm font-semibold text-white hover:bg-ink"
          >
            Sign in to join fan chat
          </button>
        ) : (
          <div className="flex gap-2">
            <label htmlFor="chat-message-input" className="visually-hidden">
              Write a fan chat message
            </label>
            <input
              id="chat-message-input"
              type="text"
              maxLength={280}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Write a message..."
              className="min-h-[44px] flex-1 rounded-2xl border border-line bg-white/85 px-3.5 text-sm text-ink placeholder:text-grey/75"
            />
            <button
              type="submit"
              disabled={sending || cooldown > 0 || !draft.trim()}
              aria-label="Send message"
              className="glass-control inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-2xl bg-blue px-3.5 text-white hover:bg-ink disabled:opacity-50"
            >
              <IconSend />
            </button>
          </div>
        )}
      </form>
    </section>
  );
}
