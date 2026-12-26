import { useEffect, useState } from 'react';
import { api } from './lib/api.js';
import {
  IconBell,
  IconChat,
  IconClose,
  IconRadio,
  IconRefresh,
  IconScorecard,
  IconSearch,
  IconTarget,
  IconUser,
} from './lib/icons.jsx';
import { useAuth } from './hooks/useAuth.js';
import { useLiveMatch } from './hooks/useLiveMatch.js';
import { usePush } from './hooks/usePush.js';
import { Scoreboard } from './components/Scoreboard.jsx';
import { BallFeed } from './components/BallFeed.jsx';
import { OverWorm } from './components/OverWorm.jsx';
import { ScorecardPanel } from './components/ScorecardPanel.jsx';
import { PredictionsPanel } from './components/PredictionsPanel.jsx';
import { FanChatPanel } from './components/FanChatPanel.jsx';
import { AskPanel } from './components/AskPanel.jsx';
import { AuthDialog } from './components/AuthDialog.jsx';
import { LoadingSkeleton } from './components/LoadingSkeleton.jsx';

const TABS = [
  { id: 'live', label: 'Live', icon: IconRadio, desktop: true },
  { id: 'predict', label: 'Predict', icon: IconTarget, desktop: true },
  { id: 'chat', label: 'Chat', icon: IconChat, desktop: false },
  { id: 'ask', label: 'Ask', icon: IconSearch, desktop: true },
  { id: 'scorecard', label: 'Card', icon: IconScorecard, desktop: true },
];

export default function App() {
  const [matchId, setMatchId] = useState('demo');
  const [matches, setMatches] = useState([]);
  const [activeTab, setActiveTab] = useState('live');
  const [authOpen, setAuthOpen] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [simNotice, setSimNotice] = useState(null);
  const [showMiniScore, setShowMiniScore] = useState(false);

  const auth = useAuth();
  const push = usePush();
  const live = useLiveMatch(matchId);

  useEffect(() => {
    const onScroll = () => {
      setShowMiniScore(window.scrollY > 210);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const miniInn =
    live.scorecard?.innings.find((i) => i.number === live.scorecard.currentInnings) ??
    live.scorecard?.innings[0] ??
    null;

  useEffect(() => {
    api
      .listMatches()
      .then((res) => {
        if (Array.isArray(res?.matches) && res.matches.length > 0) {
          setMatches(res.matches);
        }
      })
      .catch(() => {});
  }, []);

  async function handleAdminBowl() {
    if (!auth.isAdmin || simulating) return;
    setSimulating(true);
    setSimNotice(null);
    try {
      const res = await api.simulateBall(matchId);
      setSimNotice(`Bowled #${res.ball.seq}`);
      setTimeout(() => setSimNotice(null), 2200);
    } catch (err) {
      setSimNotice(err.message);
    } finally {
      setSimulating(false);
    }
  }

  function handleTabKeyDown(e, idx) {
    const visibleTabs = TABS.filter((t) => t.desktop);
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = visibleTabs[(idx + 1) % visibleTabs.length];
      setActiveTab(next.id);
      document.getElementById(`tab-${next.id}`)?.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = visibleTabs[(idx - 1 + visibleTabs.length) % visibleTabs.length];
      setActiveTab(prev.id);
      document.getElementById(`tab-${prev.id}`)?.focus();
    }
  }

  return (
    <div className="min-h-dvh pb-24 lg:pb-10">
      <a href="#main-content" className="skip-link">
        Skip to match centre
      </a>

      {/* Single polite live region for wickets & completed over totals ONLY */}
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {live.announcement}
      </div>

      {/* Loading announcer */}
      <p role="status" className="visually-hidden">
        {live.loading ? 'Loading match centre' : ''}
      </p>

      {/* Top translucent liquid-glass header */}
      <header className="glass-header sticky top-0 z-30">
        <div className="mx-auto flex w-full max-w-[82rem] items-center justify-between gap-3 px-4 py-2 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brick text-white shadow-sm">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="12" cy="12" r="8" />
                <path d="M6.5 8.5c3.5 3.5 7.5 3.5 11 7" strokeDasharray="2 2" />
              </svg>
            </span>
            <span className="truncate font-score text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
              Krikbuzz Live
            </span>

            {matches.length > 1 && (
              <label className="hidden sm:inline-flex items-center">
                <span className="visually-hidden">Select match</span>
                <select
                  value={matchId}
                  onChange={(e) => setMatchId(e.target.value)}
                  className="glass-pill min-h-[36px] rounded-xl px-2.5 text-xs font-semibold text-ink"
                >
                  {matches.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.teams?.[0]?.shortName} vs {m.teams?.[1]?.shortName}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {/* Compact mini-score pill shown ONLY after scrolling past the main scoreboard */}
          {showMiniScore && miniInn && (
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="glass-pill hidden sm:inline-flex items-center gap-2 rounded-full bg-white/90 px-3.5 py-1.5 text-xs font-semibold text-ink tabular-nums hover:border-blue"
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${
                  live.connectionState === 'live'
                    ? 'animate-live-dot bg-grass'
                    : live.connectionState === 'reconnecting'
                      ? 'bg-amber'
                      : 'bg-brick'
                }`}
              />
              <span className="font-score text-sm font-bold">{miniInn.team?.shortName}</span>
              <span className="font-score text-sm font-extrabold">
                {miniInn.runs}/{miniInn.wickets}
              </span>
              <span className="text-grey">({miniInn.overs} ov)</span>
            </button>
          )}

          <div className="flex items-center gap-2">
            {push.available && (
              <button
                type="button"
                onClick={push.toggle}
                disabled={push.busy}
                aria-pressed={push.subscribed}
                aria-label={push.subscribed ? 'Disable wicket alerts' : 'Enable wicket alerts'}
                className={`glass-control inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border px-2.5 text-xs font-semibold ${
                  push.subscribed
                    ? 'border-grass bg-grass text-white'
                    : 'border-line bg-white/75 text-ink hover:border-blue'
                }`}
              >
                <IconBell />
              </button>
            )}

            {auth.isAdmin && (
              <button
                type="button"
                onClick={handleAdminBowl}
                disabled={simulating}
                className="glass-control min-h-[40px] rounded-xl bg-grass px-3 text-xs font-semibold text-white hover:bg-ink disabled:opacity-60"
              >
                {simulating ? 'Bowling...' : 'Bowl ball'}
              </button>
            )}

            {auth.isAuthenticated ? (
              <div className="flex items-center gap-1.5">
                <span className="hidden max-w-[8rem] truncate text-xs font-semibold text-ink sm:inline">
                  {auth.user.name}
                </span>
                <button
                  type="button"
                  onClick={auth.logout}
                  className="glass-control glass-pill min-h-[40px] rounded-xl px-3 text-xs font-semibold text-ink hover:border-blue"
                >
                  Sign out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="glass-control inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue px-3.5 text-xs font-semibold text-white hover:bg-ink"
              >
                <IconUser />
                <span>Sign in</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto w-full max-w-[82rem] px-4 pt-5 sm:px-6 lg:px-8">
        {simNotice && (
          <p role="status" className="mb-3 rounded-xl bg-sky px-3 py-1.5 text-xs font-semibold text-ink">
            {simNotice}
          </p>
        )}

        {/* Reconnecting banner with scorer copy */}
        {live.connectionState === 'reconnecting' && (
          <div
            role="status"
            className="glass-panel mb-3 flex items-center justify-between gap-2 rounded-2xl border-l-4 border-l-amber px-3.5 py-2.5 text-sm font-medium text-ink"
          >
            <span>Reconnecting. You will not miss a ball.</span>
            <button
              type="button"
              onClick={live.reconnectNow}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-xl px-2.5 text-xs font-semibold text-blue hover:bg-sky/60"
            >
              <IconRefresh />
              Retry
            </button>
          </div>
        )}

        {/* While you were away banner */}
        {live.missedSummary && (
          <div
            role="status"
            className="glass-panel mb-3 flex items-center justify-between gap-3 rounded-2xl border-l-4 border-l-blue px-3.5 py-2.5 text-sm font-medium text-ink"
          >
            <span className="tabular-nums">
              You missed {live.missedSummary.balls} ball
              {live.missedSummary.balls === 1 ? '' : 's'}: {live.missedSummary.runs} run
              {live.missedSummary.runs === 1 ? '' : 's'}, {live.missedSummary.wickets} wicket
              {live.missedSummary.wickets === 1 ? '' : 's'}.
            </span>
            <button
              type="button"
              onClick={live.dismissMissedSummary}
              aria-label="Dismiss missed deliveries summary"
              className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-grey hover:bg-white/70 hover:text-ink"
            >
              <IconClose className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Offline cached notice */}
        {live.connectionState === 'offline' && live.scorecard && (
          <div
            role="status"
            className="glass-panel mb-3 rounded-2xl border-l-4 border-l-brick px-3.5 py-2.5 text-xs font-semibold text-ink"
          >
            Offline. Showing saved scorecard from{' '}
            {live.savedOfflineAt
              ? new Date(live.savedOfflineAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : 'your last visit'}
            .
          </div>
        )}

        {live.loading ? (
          <LoadingSkeleton />
        ) : live.error && !live.scorecard ? (
          <section className="glass-panel rounded-3xl p-6 text-center">
            <h1 className="font-score text-2xl font-bold text-ink">Unable to reach match centre</h1>
            <p className="mt-1.5 text-sm text-grey">{live.error}</p>
            <button
              type="button"
              onClick={live.reconnectNow}
              className="glass-control mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-blue px-5 text-sm font-semibold text-white hover:bg-ink"
            >
              <IconRefresh />
              Try again
            </button>
          </section>
        ) : (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20.5rem] xl:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
            {/* Primary column — scoreboard scrolls naturally for maximum reading room */}
            <div className="min-w-0 space-y-4">
              <Scoreboard
                scorecard={live.scorecard}
                connectionState={live.connectionState}
                savedOfflineAt={live.savedOfflineAt}
                lastBallEvent={live.lastBallEvent}
              />

              {/* Desktop glass tabs */}
              <div className="glass-panel rounded-3xl p-4 sm:p-5">
                <nav
                  aria-label="Match views"
                  className="mb-4 hidden border-b border-line/80 pb-1 lg:block"
                >
                  <div role="tablist" aria-label="Match sections" className="inline-flex gap-1 rounded-2xl bg-sky/45 p-1">
                    {TABS.filter((t) => t.desktop).map((tab, idx) => {
                      const selected =
                        activeTab === tab.id || (activeTab === 'chat' && tab.id === 'live');
                      const Icon = tab.icon;
                      return (
                        <button
                          key={tab.id}
                          id={`tab-${tab.id}`}
                          type="button"
                          role="tab"
                          aria-selected={selected}
                          onClick={() => setActiveTab(tab.id)}
                          onKeyDown={(e) => handleTabKeyDown(e, idx)}
                          className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 text-sm font-semibold transition-colors ${
                            selected
                              ? 'bg-white text-blue shadow-xs'
                              : 'text-grey hover:bg-white/50 hover:text-ink'
                          }`}
                        >
                          <Icon />
                          <span>{tab.id === 'scorecard' ? 'Scorecard' : tab.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </nav>

                {/* Active panel content */}
                <div className={activeTab === 'live' || activeTab === 'chat' ? 'block' : 'hidden lg:hidden'}>
                  {activeTab === 'chat' ? (
                    <div className="lg:hidden">
                      <FanChatPanel
                        matchId={matchId}
                        messages={live.messages}
                        setMessages={live.setMessages}
                        isAuthenticated={auth.isAuthenticated}
                        onRequireAuth={() => setAuthOpen(true)}
                      />
                    </div>
                  ) : null}

                  <div className={activeTab === 'chat' ? 'hidden lg:block space-y-4' : 'space-y-4'}>
                    <OverWorm scorecard={live.scorecard} />
                    <BallFeed
                      balls={live.balls}
                      commentary={live.commentary}
                      lastBallEvent={live.lastBallEvent}
                    />
                  </div>
                </div>

                {activeTab === 'predict' && (
                  <PredictionsPanel
                    matchId={matchId}
                    openPrediction={live.openPrediction}
                    leaderboard={live.leaderboard}
                    isAuthenticated={auth.isAuthenticated}
                    onRequireAuth={() => setAuthOpen(true)}
                    onPredicted={live.markUserPrediction}
                    user={auth.user}
                  />
                )}

                {activeTab === 'ask' && (
                  <AskPanel
                    matchId={matchId}
                    isAuthenticated={auth.isAuthenticated}
                    onRequireAuth={() => setAuthOpen(true)}
                  />
                )}

                {activeTab === 'scorecard' && (
                  <ScorecardPanel scorecard={live.scorecard} summaries={live.summaries} />
                )}
              </div>
            </div>

            {/* Desktop side-by-side Fan Chat rail */}
            <aside aria-label="Live fan chat" className="hidden lg:block lg:sticky lg:top-[4.75rem]">
              <FanChatPanel
                matchId={matchId}
                messages={live.messages}
                setMessages={live.setMessages}
                isAuthenticated={auth.isAuthenticated}
                onRequireAuth={() => setAuthOpen(true)}
              />
            </aside>
          </div>
        )}
      </main>

      {/* Mobile bottom liquid-glass tab bar (44px+ targets) */}
      <nav
        aria-label="Mobile match navigation"
        className="glass-tabbar fixed inset-x-0 bottom-0 z-30 lg:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {TABS.map((tab) => {
            const selected = activeTab === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                aria-current={selected ? 'page' : undefined}
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
                  selected ? 'text-blue' : 'text-grey'
                }`}
              >
                {selected && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 h-[2.5px] w-8 rounded-full bg-blue"
                  />
                )}
                <Icon className="h-[18px] w-[18px]" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <AuthDialog
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onLogin={auth.login}
        onSignup={auth.signup}
      />
    </div>
  );
}
