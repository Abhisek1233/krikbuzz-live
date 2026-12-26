const TOKEN_KEY = 'krikbuzz.auth.token';
const SNAPSHOT_KEY = 'krikbuzz.offline.snapshot';

export function getStoredToken() {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token) {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function saveOfflineSnapshot(matchId, snapshot) {
  try {
    const payload = {
      matchId,
      savedAt: Date.now(),
      snapshot,
    };
    window.localStorage.setItem(`${SNAPSHOT_KEY}.${matchId}`, JSON.stringify(payload));
  } catch {
    // Ignore storage errors
  }
}

export function loadOfflineSnapshot(matchId) {
  try {
    const raw = window.localStorage.getItem(`${SNAPSHOT_KEY}.${matchId}`);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function formatSavedTime(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}
