import React, { useEffect, useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { StreamlinedLoadingView } from '../../streamlined/components/StreamlinedLoadingView';
import { LoginForm } from './LoginForm';
import { SHADOW_CIRCUIT_ENABLED } from '../../config/featureFlags';
// The one startup lockup and handoff fade shared by every edition.
import '../../../apps/streamlined/startup.css';

interface AuthGuardProps {
  children: React.ReactNode;
}

// The fade is 180ms in startup.css; this only removes a cover whose fade never
// ran (reduced/no motion hides it at once) or whose end event was missed.
const HANDOFF_REMOVAL_MS = 400;

export function AuthGuard({ children }: AuthGuardProps) {
  const { user, loading, error } = useAuth();
  const isReconnecting = error?.startsWith('Still reconnecting');
  // Handoff is presentation only. The moment loading ends, the app or sign-in
  // is mounted and takes input; the cover, now inert, fades over it.
  const [cover, setCover] = useState<'shown' | 'leaving' | 'gone'>(loading ? 'shown' : 'gone');
  if (loading && cover !== 'shown') setCover('shown');
  if (!loading && cover === 'shown') setCover('leaving');
  useEffect(() => {
    if (cover !== 'leaving') return;
    const removal = window.setTimeout(() => setCover('gone'), HANDOFF_REMOVAL_MS);
    return () => window.clearTimeout(removal);
  }, [cover]);
  // Local-only visual QA escape hatch for previewing Entertainment surfaces without test credentials.
  const isLocalEntertainmentPreview = typeof window !== 'undefined'
    && (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost')
    && ['shado-tv', 'shadow-mystery', 'shadow-runner', ...(SHADOW_CIRCUIT_ENABLED ? ['shadow-circuit'] : [])].includes(new URLSearchParams(window.location.search).get('localPreview') ?? '');

  if (isLocalEntertainmentPreview) {
    return <>{children}</>;
  }

  const leaving = !loading && cover !== 'gone';

  return (
    <>
      {loading ? null : user ? children : <LoginForm />}
      {(loading || leaving) && (
        <div
          className="streamlined-startup-cover"
          style={{ pointerEvents: leaving ? 'none' : undefined }}
          data-startup-handoff={leaving ? 'leaving' : undefined}
          aria-hidden={leaving || undefined}
          onAnimationEnd={event => { if (leaving && event.target === event.currentTarget) setCover('gone'); }}
        >
          <StreamlinedLoadingView
            fullscreen
            message="Loading Shado..."
            note={error ? (isReconnecting ? error : `Error: ${error}`) : null}
            noteTone={isReconnecting ? 'info' : 'error'}
          />
        </div>
      )}
    </>
  );
}
