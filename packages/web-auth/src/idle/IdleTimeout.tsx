import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Clock3, LogOut } from 'lucide-react';
import { useAuth } from '@solara/api-client/react';
import { Button, Modal } from '@solara/ui';

export interface IdleTimeoutProps {
  /** Idle minutes before sign-out (`me.session.idleMinutes`, platform setting, default 30). */
  minutes?: number;
  /** Seconds of warning before sign-out. Default 60. */
  warningSeconds?: number;
  /** localStorage key shared by tabs of the same app so activity in one tab keeps the others alive. */
  storageKey?: string;
}

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'mousemove', 'scroll'] as const;
const STORAGE_WRITE_INTERVAL_MS = 5_000;

function readShared(storageKey: string): number | null {
  try {
    const raw = window.localStorage.getItem(storageKey);
    const value = raw ? Number(raw) : NaN;
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Signs the user out after `minutes` without activity (BRD p.14; auth contract SESSION_EXPIRED). A warning modal
 * appears `warningSeconds` before; "Stay signed in" touches the session (GET /auth/me). On expiry it signs out and
 * goes to /sign-in?reason=expired.
 */
export function IdleTimeout({ minutes, warningSeconds = 60, storageKey = 'solara.lastActivity' }: IdleTimeoutProps) {
  const auth = useAuth();
  const navigate = useNavigate();
  const idleMinutes = minutes ?? auth.me?.session?.idleMinutes ?? 0;
  const enabled = auth.status === 'authenticated' && idleMinutes > 0;
  const timeoutMs = idleMinutes * 60_000;
  const warningMs = Math.min(warningSeconds * 1000, timeoutMs);

  const lastActivity = useRef(Date.now());
  const lastWrite = useRef(0);
  const expired = useRef(false);
  const warningRef = useRef(false);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const authRef = useRef(auth);
  authRef.current = auth;

  const markActive = useCallback(
    (now: number = Date.now()) => {
      lastActivity.current = now;
      if (now - lastWrite.current >= STORAGE_WRITE_INTERVAL_MS) {
        lastWrite.current = now;
        try {
          window.localStorage.setItem(storageKey, String(now));
        } catch {
          // Storage can be unavailable (private mode); this tab still tracks its own activity.
        }
      }
    },
    [storageKey],
  );

  const expire = useCallback(async () => {
    if (expired.current) return;
    expired.current = true;
    setSecondsLeft(null);
    try {
      await authRef.current.signOut();
    } catch {
      // The session is ending anyway; the sign-in page is the destination either way.
    }
    navigate('/sign-in?reason=expired', { replace: true });
  }, [navigate]);

  useEffect(() => {
    if (!enabled) return;
    expired.current = false;
    lastActivity.current = Date.now();
    lastWrite.current = 0;
    markActive();

    const onActivity = () => {
      // While the warning is open only its buttons count, so a stray mouse move doesn't hide it.
      if (!warningRef.current) markActive();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== storageKey || !event.newValue) return;
      const value = Number(event.newValue);
      if (Number.isFinite(value) && value > lastActivity.current) lastActivity.current = value;
    };

    for (const name of ACTIVITY_EVENTS) window.addEventListener(name, onActivity, { passive: true });
    window.addEventListener('storage', onStorage);

    const tick = () => {
      const shared = readShared(storageKey);
      if (shared !== null && shared > lastActivity.current) lastActivity.current = shared;
      const remaining = timeoutMs - (Date.now() - lastActivity.current);
      if (remaining <= 0) {
        warningRef.current = false;
        void expire();
      } else if (remaining <= warningMs) {
        warningRef.current = true;
        setSecondsLeft(Math.ceil(remaining / 1000));
      } else if (warningRef.current) {
        warningRef.current = false;
        setSecondsLeft(null);
      }
    };
    const interval = window.setInterval(tick, 1000);

    return () => {
      window.clearInterval(interval);
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, onActivity);
      window.removeEventListener('storage', onStorage);
    };
  }, [enabled, timeoutMs, warningMs, storageKey, markActive, expire]);

  const stay = () => {
    warningRef.current = false;
    lastWrite.current = 0;
    markActive();
    setSecondsLeft(null);
    // Touch the server session so its idle clock restarts too.
    authRef.current.reloadMe().catch(() => undefined);
  };

  const signOutNow = async () => {
    expired.current = true;
    warningRef.current = false;
    setSecondsLeft(null);
    try {
      await authRef.current.signOut();
    } finally {
      navigate('/sign-in?reason=signed_out', { replace: true });
    }
  };

  if (!enabled || secondsLeft === null) return null;

  return (
    <Modal
      open
      role="alertdialog"
      onClose={stay}
      dismissible={false}
      hideCloseButton
      size="sm"
      title="Are you still there?"
      description={`For your security, we’ll sign you out in ${secondsLeft} ${secondsLeft === 1 ? 'second' : 'seconds'}.`}
      footer={
        <>
          <Button icon={LogOut} onClick={signOutNow}>
            Sign out
          </Button>
          <Button variant="primary" icon={Clock3} onClick={stay} autoFocus>
            Stay signed in
          </Button>
        </>
      }
    />
  );
}
