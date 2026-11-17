import { PrivateMediaImage } from './PrivateMediaImage'
import React, { useEffect, useState } from 'react';
import { Ghost, LockKeyhole } from 'lucide-react';
import { getPresenceOption } from '../../lib/presence';
import { getSupabaseImageTransformUrl } from '../../lib/storageImageTransforms';
import { getReadableTextColor } from '../../lib/utils';
import { usePresenceForUser } from '../../hooks/usePresence';
import { useUserChannelBans } from '../../hooks/useUserChannelBans';
import type { PresenceState, PresenceVisibility } from '../../types';

interface AvatarProps {
  src?: string;
  alt: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  fallback?: string;
  className?: string;
  status?: 'online' | 'away' | 'busy' | 'offline';
  userId?: string;
  presenceState?: PresenceState;
  presenceVisibility?: PresenceVisibility | null;
  color?: string;
  showStatus?: boolean;
  loading?: 'eager' | 'lazy';
  fetchPriority?: 'high' | 'low' | 'auto';
}

const sizeClasses = {
  sm: 'w-6 h-6 text-xs',
  md: 'w-8 h-8 text-sm',
  lg: 'w-12 h-12 text-lg',
  xl: 'w-16 h-16 text-xl',
};

const sizePixels = {
  sm: 24,
  md: 32,
  lg: 48,
  xl: 64,
};

export const Avatar = React.memo(function Avatar({
  src,
  alt,
  size = 'md',
  fallback,
  className = '',
  status,
  userId,
  presenceState,
  presenceVisibility,
  color,
  showStatus,
  loading = 'lazy',
  fetchPriority,
}: AvatarProps) {
  const [imageError, setImageError] = useState(false);
  const initials = fallback || alt.split(' ').map(n => n[0]).join('').toUpperCase();
  const pixelSize = sizePixels[size];
  // At 32px and below the gradient, glow border and ring crowd the initials,
  // so small fallbacks use a flat disc with at most two bold letters.
  const showsFallback = !src || imageError;
  const plainFallback = showsFallback && pixelSize <= 32;
  const fallbackText = plainFallback ? Array.from(initials).slice(0, 2).join('') : initials;
  const plainFallbackTextColor = plainFallback && color && /^#[0-9a-f]{6}$/i.test(color)
    ? getReadableTextColor(color)
    : undefined;
  const livePresence = usePresenceForUser(userId);
  const { hasActiveBan } = useUserChannelBans(userId, { fetch: false, subscribe: false });
  const resolvedPresenceState =
    presenceState ||
    livePresence?.presence_state ||
    (presenceVisibility === 'invisible' ? 'invisible' : undefined);
  const legacyPresence = getPresenceOption(status);
  const showInvisible = resolvedPresenceState === 'invisible';
  const showLiveOnline = showStatus && resolvedPresenceState === 'online';
  const showLegacyStatus = showStatus && !resolvedPresenceState && status;
  const statusPosition = hasActiveBan ? '-top-1 -right-1' : '-bottom-0.5 -right-0.5';
  const optimizedSrc = getSupabaseImageTransformUrl(src, {
    width: pixelSize * 3,
    height: pixelSize * 3,
    resize: 'cover',
    quality: 80,
  });
  const imagePriorityProps = fetchPriority
    ? ({ fetchpriority: fetchPriority } as React.ImgHTMLAttributes<HTMLImageElement> & {
        fetchpriority: AvatarProps['fetchPriority'];
      })
    : {};

  useEffect(() => {
    setImageError(false);
  }, [src]);
  
  return (
    <div className={`relative inline-block ${className}`}>
      <div
        className={`
        ${sizeClasses[size]}
        rounded-full
        overflow-hidden
        ${plainFallback
          ? (color ? '' : 'border border-[var(--border-subtle)] bg-[var(--theme-elevated)]')
          : (color ? '' : 'border border-[var(--border-glow)] bg-[linear-gradient(180deg,rgba(255,240,184,0.12),rgba(255,255,255,0.04)_26%,rgba(14,16,17,0.98)_100%)]')}
        flex items-center justify-center
        text-[var(--text-gold)]
        ${plainFallback
          ? 'font-semibold tracking-normal'
          : 'font-medium ring-2 ring-[rgba(255,255,255,0.08)]'}
        transition-[filter,opacity,transform] duration-200 hover:scale-105
        ${hasActiveBan ? 'opacity-60 grayscale' : ''}
      `}
        style={{
          ...(color ? { backgroundColor: color, color: plainFallbackTextColor } : undefined),
          ...(plainFallback ? { fontSize: size === 'sm' ? '0.6875rem' : '0.8125rem', lineHeight: 1 } : undefined),
        }}
        data-avatar-fallback={showsFallback ? (plainFallback ? 'plain' : 'decorated') : undefined}
      >
        {src && !imageError ? (
          <PrivateMediaImage
            src={optimizedSrc}
            alt={alt}
            width={pixelSize}
            height={pixelSize}
            loading={loading}
            {...imagePriorityProps}
            decoding="async"
            draggable={false}
            className="w-full h-full object-cover"
            onError={() => setImageError(true)}
          />
        ) : (
          <span className="select-none">{fallbackText}</span>
        )}
      </div>
      
      {showInvisible && (
        <div
          className={`absolute ${hasActiveBan ? '-top-1 -right-1' : '-bottom-1 -right-1'} inline-flex h-4 w-4 items-center justify-center rounded-full border border-[rgba(255,255,255,0.14)] bg-[rgba(10,11,12,0.94)] text-[rgb(213,220,232)] shadow-[0_0_12px_rgba(255,255,255,0.14)]`}
          role="img"
          aria-label="Invisible status"
          title="Invisible"
        >
          <Ghost className="h-2.5 w-2.5" />
        </div>
      )}

      {!showInvisible && showLiveOnline && (
        <div
          className={`absolute ${statusPosition} h-3 w-3 rounded-full border-2 border-[var(--bg-shell)] bg-[#22c55e] shadow-[0_0_12px_rgba(34,197,94,0.55)]`}
          role="img"
          aria-label="Online status"
        />
      )}

      {!showInvisible && showLegacyStatus && (
        <div className={`
          absolute ${statusPosition}
          w-3 h-3 rounded-full border-2 border-[var(--bg-shell)]
          ${legacyPresence.dotClass}
        `}
          role="img"
          aria-label={`${legacyPresence.label} status`}
        />
      )}

      {hasActiveBan && (
        <div
          className="absolute -bottom-1 -right-1 inline-flex h-4 w-4 items-center justify-center rounded-full border border-[rgba(255,240,184,0.22)] bg-[rgba(10,11,12,0.96)] text-[rgb(233,199,108)] shadow-[0_0_14px_rgba(215,170,70,0.24)]"
          role="img"
          aria-label="Active channel ban"
          title="Channel banned"
        >
          <LockKeyhole className="h-2.5 w-2.5" />
        </div>
      )}
    </div>
  );
})
