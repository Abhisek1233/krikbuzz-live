import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyBall,
  buildScorecard,
  createInitialMatchState,
  getOpenPredictionTarget,
} from '@krikbuzz/shared';
import { api } from '../lib/api.js';
import { loadOfflineSnapshot, saveOfflineSnapshot } from '../lib/storage.js';

function reconstructState(matchMeta, balls) {
  let state = createInitialMatchState({
    matchId: matchMeta.id,
    cycle: matchMeta.cycle,
    maxOvers: matchMeta.maxOvers,
    teams: matchMeta.teams,
    squads: matchMeta.squads,
  });
  for (const ball of balls) {
    if (ball.cycle === matchMeta.cycle) {
      state = applyBall(state, ball);
    }
  }
  state.lastSeq = balls.length > 0 ? Math.max(...balls.map((b) => b.seq)) : 0;
  return state;
}

/**
 * Core realtime match hook:
 * - Loads snapshot first (fast paint, never replays full history).
 * - Connects native WebSocket `/ws?matchId=&since=<lastSeq>`.
 * - Ignores duplicate `seq`, detects skipped `seq` and repairs via REST.
 * - Reconnects with exponential backoff + random jitter, on `online`, and on `visibilitychange`.
 * - Tracks "While you were away" missed balls summary after a disconnect.
 * - Saves offline snapshot with timestamp for PWA offline viewing.
 * - Emits polite aria-live announcements ONLY for wickets and over totals.
 */
export function useLiveMatch(matchId) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [connectionState, setConnectionState] = useState('connecting'); // live | reconnecting | offline
  const [matchMeta, setMatchMeta] = useState(null);
  const [scorecard, setScorecard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [commentary, setCommentary] = useState({});
  const [openPrediction, setOpenPrediction] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [messages, setMessages] = useState([]);
  const [summaries, setSummaries] = useState([]);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const [savedOfflineAt, setSavedOfflineAt] = useState(null);
  const [missedSummary, setMissedSummary] = useState(null);
  const [announcement, setAnnouncement] = useState('');
  const [lastBallEvent, setLastBallEvent] = useState(null);

  const matchMetaRef = useRef(null);
  const matchStateRef = useRef(null);
  const commentaryRef = useRef({});
  const summariesRef = useRef([]);
  const lastSeqRef = useRef(0);
  const seenSeqsRef = useRef(new Set());
  const wsRef = useRef(null);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef(null);
  const wasDisconnectedRef = useRef(false);
  const replayBatchRef = useRef([]);
  const replayFlushTimerRef = useRef(null);
  const gapRepairingRef = useRef(false);
  const lastAnnouncedRef = useRef('');

  const announcePolitely = useCallback((text) => {
    if (!text) return;
    // Append NBSP on repeats so screen readers re-announce identical text
    const next = text === lastAnnouncedRef.current ? `${text}\u00A0` : text;
    lastAnnouncedRef.current = next;
    setAnnouncement(next);
  }, []);

  const persistSnapshot = useCallback((meta, sc, nextBalls, nextCommentary, nextSummaries, seq) => {
    const ts = Date.now();
    setLastUpdatedAt(ts);
    setSavedOfflineAt(ts);
    saveOfflineSnapshot(matchId, {
      match: meta,
      scorecard: sc,
      recentBalls: nextBalls.slice(-60),
      commentary: nextCommentary,
      summaries: nextSummaries,
      lastSeq: seq,
    });
  }, [matchId]);

  const flushReplaySummary = useCallback(() => {
    const batch = replayBatchRef.current;
    if (batch.length === 0) return;
    const runs = batch.reduce((sum, b) => sum + b.runs.bat + b.runs.extra, 0);
    const wickets = batch.filter((b) => b.wicket !== null).length;
    setMissedSummary({
      balls: batch.length,
      runs,
      wickets,
      ts: Date.now(),
    });
    replayBatchRef.current = [];
  }, []);

  const applyIncomingBall = useCallback(
    (ball, { fromReplay = false } = {}) => {
      if (!ball || typeof ball.seq !== 'number') return;
      if (ball.seq <= lastSeqRef.current && seenSeqsRef.current.has(ball.seq)) return;

      // Detect gap in monotonic sequence and repair over REST
      if (lastSeqRef.current > 0 && ball.seq > lastSeqRef.current + 1 && !gapRepairingRef.current) {
        gapRepairingRef.current = true;
        const gapSince = lastSeqRef.current;
        api
          .getBallsAfter(matchId, gapSince)
          .then((res) => {
            if (Array.isArray(res?.balls)) {
              for (const missed of res.balls) {
                applyIncomingBall(missed, { fromReplay: true });
              }
            }
          })
          .catch(() => {
            // Will retry on next reconnect
          })
          .finally(() => {
            gapRepairingRef.current = false;
          });
      }

      if (seenSeqsRef.current.has(ball.seq)) return;
      seenSeqsRef.current.add(ball.seq);
      lastSeqRef.current = Math.max(lastSeqRef.current, ball.seq);

      const meta = matchMetaRef.current;
      if (!meta) return;

      let state = matchStateRef.current;
      const isNewCycle = state && ball.cycle > state.cycle;
      if (!state || isNewCycle) {
        const nextMeta = { ...meta, cycle: ball.cycle, status: 'live', result: null };
        matchMetaRef.current = nextMeta;
        setMatchMeta(nextMeta);
        state = createInitialMatchState({
          matchId: nextMeta.id,
          cycle: ball.cycle,
          maxOvers: nextMeta.maxOvers,
          teams: nextMeta.teams,
          squads: nextMeta.squads,
        });
        setBalls([]);
        setSummaries([]);
        setOpenPrediction({
          cycle: ball.cycle,
          innings: 1,
          over: 2,
          locked: false,
          lockedAt: null,
          userPrediction: null,
        });
      }

      const prevInn = state.innings[ball.innings];
      const prevCompletedOvers = prevInn ? Math.floor(prevInn.legalBalls / 6) : 0;
      const nextState = applyBall(state, ball);
      matchStateRef.current = nextState;

      const nextScorecard = buildScorecard(nextState);
      setScorecard(nextScorecard);
      setLastUpdatedAt(ball.ts || Date.now());
      setLastBallEvent({
        seq: ball.seq,
        isWicket: Boolean(ball.wicket),
        isBoundary: ball.runs.bat === 4 || ball.runs.bat === 6,
        ts: Date.now(),
      });

      // Update open prediction lock status immediately when target over starts
      const openTarget = getOpenPredictionTarget(nextState);
      setOpenPrediction((prev) => {
        if (!openTarget) return null;
        const switchedTarget =
          !prev ||
          prev.cycle !== nextState.cycle ||
          prev.innings !== openTarget.innings ||
          prev.over !== openTarget.over;
        return {
          cycle: nextState.cycle,
          innings: openTarget.innings,
          over: openTarget.over,
          locked: false,
          lockedAt: null,
          userPrediction: switchedTarget ? null : prev.userPrediction,
        };
      });

      setBalls((prev) => {
        const next = isNewCycle ? [ball] : [...prev.filter((b) => b.seq !== ball.seq), ball];
        next.sort((a, b) => a.seq - b.seq);
        const trimmed = next.slice(-80);
        if (ball.seq % 3 === 0 || ball.wicket) {
          saveOfflineSnapshot(matchId, {
            match: matchMetaRef.current,
            scorecard: nextScorecard,
            recentBalls: trimmed.slice(-60),
            commentary: commentaryRef.current,
            summaries: summariesRef.current,
            lastSeq: lastSeqRef.current,
          });
        }
        return trimmed;
      });

      if (fromReplay) {
        replayBatchRef.current.push(ball);
        if (replayFlushTimerRef.current) clearTimeout(replayFlushTimerRef.current);
        replayFlushTimerRef.current = setTimeout(flushReplaySummary, 350);
      } else {
        // Announce ONLY wickets and completed over totals via aria-live="polite"
        const nextInn = nextState.innings[ball.innings];
        if (ball.wicket) {
          announcePolitely(
            `Wicket. ${ball.wicket.batter} out ${ball.wicket.kind}. Score ${nextInn.runs} for ${nextInn.wickets}.`
          );
        } else if (nextInn && Math.floor(nextInn.legalBalls / 6) > prevCompletedOvers) {
          const completedOver = Math.floor(nextInn.legalBalls / 6);
          const overRuns = nextInn.overTotals[String(completedOver)] ?? 0;
          announcePolitely(
            `End of over ${completedOver}. ${overRuns} runs. Total ${nextInn.runs} for ${nextInn.wickets}.`
          );
        }
      }
    },
    [announcePolitely, flushReplaySummary, matchId]
  );

  const loadInitialData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [snap, lbRes, chatRes] = await Promise.all([
        api.getSnapshot(matchId),
        api.getLeaderboard(matchId).catch(() => ({ leaderboard: [] })),
        api.getChat(matchId).catch(() => ({ messages: [] })),
      ]);

      const meta = snap.match;
      const recent = snap.recentBalls ?? [];
      const rebuilt = reconstructState(meta, recent);

      matchMetaRef.current = meta;
      matchStateRef.current = rebuilt;
      commentaryRef.current = snap.commentary ?? {};
      summariesRef.current = snap.summaries ?? [];
      lastSeqRef.current = snap.lastSeq ?? (recent.at(-1)?.seq ?? 0);
      seenSeqsRef.current = new Set(recent.map((b) => b.seq));

      setMatchMeta(meta);
      setScorecard(snap.scorecard);
      setBalls(recent);
      setCommentary(snap.commentary ?? {});
      setOpenPrediction(snap.openPrediction ?? null);
      setSummaries(snap.summaries ?? []);
      setLeaderboard(lbRes.leaderboard ?? []);
      setMessages(chatRes.messages ?? []);
      persistSnapshot(
        meta,
        snap.scorecard,
        recent,
        snap.commentary ?? {},
        snap.summaries ?? [],
        lastSeqRef.current
      );
      setLoading(false);
      return true;
    } catch (err) {
      // Fallback to cached offline scorecard with saved timestamp
      const cached = loadOfflineSnapshot(matchId);
      if (cached?.snapshot) {
        setMatchMeta(cached.snapshot.match);
        setScorecard(cached.snapshot.scorecard);
        setBalls(cached.snapshot.recentBalls ?? []);
        setCommentary(cached.snapshot.commentary ?? {});
        setSummaries(cached.snapshot.summaries ?? []);
        setSavedOfflineAt(cached.savedAt);
        setLastUpdatedAt(cached.savedAt);
        setConnectionState('offline');
        setError(null);
      } else {
        setError(err.message || 'Could not load match data');
      }
      setLoading(false);
      return false;
    }
  }, [matchId, persistSnapshot]);

  useEffect(() => {
    let disposed = false;

    function clearTimer() {
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    }

    function connectWs() {
      if (disposed) return;
      if (!navigator.onLine) {
        setConnectionState('offline');
        wasDisconnectedRef.current = true;
        return;
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(
        matchId
      )}&since=${encodeURIComponent(lastSeqRef.current)}`;

      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) return;
        reconnectAttemptRef.current = 0;
        setConnectionState('live');
      };

      ws.onmessage = (event) => {
        if (disposed) return;
        let payload;
        try {
          payload = JSON.parse(event.data);
        } catch {
          return;
        }
        if (payload.type === 'ball') {
          applyIncomingBall(payload, { fromReplay: wasDisconnectedRef.current });
        } else if (payload.type === 'commentary') {
          setCommentary((prev) => {
            const next = { ...prev, [payload.ballSeq]: payload.text };
            commentaryRef.current = next;
            return next;
          });
        } else if (payload.type === 'chat' && payload.message) {
          setMessages((prev) => {
            if (prev.some((m) => m.id === payload.message.id)) return prev;
            return [...prev.slice(-99), payload.message];
          });
        } else if (payload.type === 'leaderboard' && Array.isArray(payload.rows)) {
          setLeaderboard(payload.rows);
        } else if (payload.type === 'summary') {
          setSummaries((prev) => {
            const next = [
              ...prev.filter((s) => s.innings !== payload.innings),
              { innings: payload.innings, lines: payload.lines, source: payload.source },
            ];
            summariesRef.current = next;
            return next;
          });
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        wasDisconnectedRef.current = true;
        if (!navigator.onLine) {
          setConnectionState('offline');
          return;
        }
        setConnectionState('reconnecting');
        const attempt = reconnectAttemptRef.current;
        reconnectAttemptRef.current = Math.min(attempt + 1, 6);
        const baseDelay = Math.min(12000, 700 * 2 ** attempt);
        const jitter = Math.floor(Math.random() * 600);
        clearTimer();
        reconnectTimerRef.current = setTimeout(() => {
          connectWs();
        }, baseDelay + jitter);
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    loadInitialData().then((ok) => {
      if (ok && !disposed) connectWs();
    });

    const handleOnline = () => {
      if (disposed) return;
      clearTimer();
      setConnectionState('reconnecting');
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) return;
      connectWs();
    };

    const handleOffline = () => {
      if (disposed) return;
      wasDisconnectedRef.current = true;
      setConnectionState('offline');
    };

    const handleVisibility = () => {
      if (disposed || document.visibilityState !== 'visible') return;
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        clearTimer();
        connectWs();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      disposed = true;
      clearTimer();
      if (replayFlushTimerRef.current) clearTimeout(replayFlushTimerRef.current);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
      wsRef.current?.close();
    };
  }, [applyIncomingBall, loadInitialData, matchId]);

  const refreshLeaderboard = useCallback(async () => {
    const res = await api.getLeaderboard(matchId);
    setLeaderboard(res.leaderboard ?? []);
  }, [matchId]);

  const markUserPrediction = useCallback((prediction) => {
    setOpenPrediction((prev) => (prev ? { ...prev, userPrediction: prediction } : prev));
  }, []);

  const dismissMissedSummary = useCallback(() => {
    setMissedSummary(null);
  }, []);

  const reconnectNow = useCallback(() => {
    loadInitialData();
  }, [loadInitialData]);

  return {
    loading,
    error,
    connectionState,
    matchMeta,
    scorecard,
    balls,
    commentary,
    openPrediction,
    leaderboard,
    messages,
    summaries,
    lastUpdatedAt,
    savedOfflineAt,
    missedSummary,
    announcement,
    lastBallEvent,
    refreshLeaderboard,
    markUserPrediction,
    dismissMissedSummary,
    reconnectNow,
    setMessages,
  };
}
