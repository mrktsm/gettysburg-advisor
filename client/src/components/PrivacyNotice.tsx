import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { acknowledgeNotice, ensureSession, isNoticeAcknowledged } from '../session/session';
import { onSessionChanged, onSessionExpired } from '../session/sessionEvents';

type GateProps = {
  /** False for backend-free modes (mock replies, the course-list preview) that
   * have no real session to start. */
  enabled: boolean;
  children: ReactNode;
};

/**
 * Starts this tab's anonymous session (`POST /sessions`) and blocks the app
 * behind a privacy notice until it's acknowledged — shown again for every
 * fresh session, including right after a `410 Gone` clears a stale one.
 *
 * Blocked whenever NOT (session ready AND acknowledged): during the initial
 * `POST /sessions` round trip, while the notice itself is up, and again
 * right after a 410-triggered restart.
 */
export function PrivacyGate({ enabled, children }: GateProps) {
  const [sessionReady, setSessionReady] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    // Set true on every (re)run, not just at useRef's initial value: in dev,
    // StrictMode mounts, cleans up, and remounts each effect once, which
    // would otherwise leave this stuck at false after the first cleanup even
    // though the component is genuinely still mounted.
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const start = useCallback(() => {
    ensureSession()
      .then(() => {
        if (!mountedRef.current) return;
        setError(null);
        setAcknowledged(isNoticeAcknowledged());
        setSessionReady(true);
      })
      .catch((cause) => {
        if (!mountedRef.current) return;
        setSessionReady(false);
        setError(cause instanceof Error ? cause.message : 'Could not start a session.');
      });
  }, []);

  // A 410 clears the stored session eagerly (apiFetch); mirror that here so
  // the gate blocks again immediately instead of waiting on the new session.
  const restart = useCallback(() => {
    setSessionReady(false);
    setError(null);
    start();
  }, [start]);

  useEffect(() => {
    if (!enabled) return;
    start();
    const unsubscribe = onSessionExpired(restart);
    const unchanged = onSessionChanged(restart);
    return () => { unsubscribe(); unchanged(); };
  }, [enabled, start, restart]);

  if (!enabled) return <>{children}</>;

  const blocked = !sessionReady || !acknowledged;

  return (
    <>
      {/* `inert` (not just aria-hidden/pointer-events-none) stops keyboard
          focus from reaching the app underneath while gated. */}
      <div aria-hidden={blocked || undefined} inert={blocked}>
        {children}
      </div>
      {blocked && !error && (sessionReady ? (
        <NoticeDialog
          onContinue={() => {
            acknowledgeNotice();
            setAcknowledged(true);
          }}
        />
      ) : (
        <LoadingDialog />
      ))}
      {error && <SessionErrorDialog message={error} onRetry={restart} />}
    </>
  );
}

function LoadingDialog() {
  return (
    <>
      <div aria-hidden="true" className="privacy-notice-scrim" />
      <div role="status" aria-live="polite" className="privacy-notice-dialog bg-white text-gburg-ink">
        <p className="privacy-notice-body text-gburg-gray">Starting your session…</p>
      </div>
    </>
  );
}

function NoticeDialog({ onContinue }: { onContinue: () => void }) {
  const continueRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    continueRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <>
      <div aria-hidden="true" className="privacy-notice-scrim" />
      <div role="dialog" aria-modal="true" aria-labelledby="privacy-notice-title" className="privacy-notice-dialog bg-white text-gburg-ink">
        <h2 id="privacy-notice-title" className="privacy-notice-title">
          Before you start
        </h2>
        <div className="privacy-notice-body text-gburg-gray">
          <p>Anything you share here is self-reported; we don’t check it against any school record.</p>
          <p>Your conversation and course plan are temporarily saved in this browser tab so refreshing keeps them. Browsers may restore tab sessions.</p>
          <p>The app clears saved conversation and plan data when it detects that your session has expired or changed. Conversations are not saved to the server database.</p>
          <p>When you ask a question, only what that question needs is sent to the AI model that answers it.</p>
        </div>
        <div className="privacy-notice-actions">
          <button
            ref={continueRef}
            type="button"
            onClick={onContinue}
            className="privacy-notice-continue bg-gburg-blue text-white hover:bg-gburg-blue/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gburg-blue focus-visible:outline-offset-2"
          >
            I understand, continue
          </button>
        </div>
      </div>
    </>
  );
}

function SessionErrorDialog({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <>
      <div aria-hidden="true" className="privacy-notice-scrim" />
      <div role="alertdialog" aria-modal="true" aria-labelledby="session-error-title" className="privacy-notice-dialog bg-white text-gburg-ink">
        <h2 id="session-error-title" className="privacy-notice-title">
          Couldn’t start a session
        </h2>
        <p className="privacy-notice-body text-gburg-gray">{message}</p>
        <div className="privacy-notice-actions">
          <button
            type="button"
            onClick={onRetry}
            className="privacy-notice-continue bg-gburg-blue text-white hover:bg-gburg-blue/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gburg-blue focus-visible:outline-offset-2"
          >
            Try again
          </button>
        </div>
      </div>
    </>
  );
}
