import { useEffect, useRef, useState } from 'react';
import { IconClose } from '../lib/icons.jsx';

/**
 * Native <dialog> modal for Sign Up and Log In.
 * Follows modern dialog accessibility: showModal(), no redundant role="dialog",
 * Escape handling, and light-dismiss pointer fallback.
 */
export function AuthDialog({ open, onClose, onLogin, onSignup }) {
  const dialogRef = useRef(null);
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        setError(null);
        try {
          dialog.showModal();
        } catch {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Light-dismiss fallback for browsers without native `closedby="any"`
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    const outside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onDown = (e) => {
      pressedOutside = outside(e);
    };
    const onUp = (e) => {
      if (pressedOutside && outside(e)) {
        dialog.close();
      }
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'login') {
        await onLogin(email, password);
      } else {
        await onSignup(name, email, password);
      }
      setPassword('');
      onClose();
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="auth-dialog-title"
      closedby="any"
      onClose={() => onClose()}
    >
      <div className="glass-modal rounded-3xl p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 id="auth-dialog-title" className="font-score text-2xl font-bold text-ink">
              {mode === 'login' ? 'Sign in to Krikbuzz Live' : 'Create a fan account'}
            </h1>
            <p className="mt-0.5 text-xs text-grey">
              Sign in to predict overs, chat, and ask verified match questions.
            </p>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Close sign in dialog"
            className="glass-control inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-grey hover:bg-white hover:text-ink"
          >
            <IconClose />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-2xl bg-sky/75 p-1">
          <button
            type="button"
            aria-pressed={mode === 'login'}
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`min-h-[40px] rounded-xl text-sm font-semibold transition-colors ${
              mode === 'login'
                ? 'bg-blue text-white shadow-sm'
                : 'bg-transparent text-ink/75 hover:bg-white/60 hover:text-ink'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            aria-pressed={mode === 'signup'}
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`min-h-[40px] rounded-xl text-sm font-semibold transition-colors ${
              mode === 'signup'
                ? 'bg-blue text-white shadow-sm'
                : 'bg-transparent text-ink/75 hover:bg-white/60 hover:text-ink'
            }`}
          >
            Sign up
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          {mode === 'signup' && (
            <div>
              <label htmlFor="auth-name" className="mb-1 block text-xs font-semibold text-ink">
                Name
              </label>
              <input
                id="auth-name"
                type="text"
                autoComplete="name"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="min-h-[44px] w-full rounded-2xl border border-line bg-white/90 px-3.5 text-sm text-ink"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="mb-1 block text-xs font-semibold text-ink">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              autoFocus
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="min-h-[44px] w-full rounded-2xl border border-line bg-white/90 px-3.5 text-sm text-ink"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="mb-1 block text-xs font-semibold text-ink">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="min-h-[44px] w-full rounded-2xl border border-line bg-white/90 px-3.5 text-sm text-ink"
            />
          </div>

          {error && (
            <p role="alert" className="rounded-xl bg-brick/10 px-3 py-2 text-xs font-semibold text-brick">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="glass-control min-h-[44px] w-full rounded-2xl bg-blue px-4 py-2.5 text-sm font-semibold text-white hover:bg-ink disabled:opacity-60"
          >
            {busy ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>
      </div>
    </dialog>
  );
}
