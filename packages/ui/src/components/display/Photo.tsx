import { useEffect, useState, type CSSProperties, type MouseEventHandler, type ReactNode } from 'react';
import { ImageOff } from 'lucide-react';
import { cn } from '../../cn';
import { Icon } from './Icon';

export interface PhotoProps {
  /** Image URL (signed S3 URL or a static asset). Omit to show the unavailable state. */
  src?: string | null;
  /** Alternative text; pass "" for decorative images. */
  alt: string;
  /** Fixed height in px (prototype photos use inline heights such as 211 or 365). */
  height?: number | string;
  aspectRatio?: string;
  /** Overlay content in the bottom-left corner, usually pills. */
  overlay?: ReactNode;
  /** Opens a viewer; renders the photo as a button. */
  onOpen?: MouseEventHandler<HTMLButtonElement>;
  /** Accessible name for the open button ("Open photo Battery module 05"). */
  openLabel?: string;
  /** Text shown when the image cannot be loaded. */
  unavailableText?: string;
  loading?: 'lazy' | 'eager';
  className?: string;
  style?: CSSProperties;
}

/** `.photo`: rounded, cover-fitted image with an overlay slot, loading shimmer and error fallback. */
export function Photo({
  src,
  alt,
  height,
  aspectRatio,
  overlay,
  onOpen,
  openLabel,
  unavailableText = 'Photo unavailable',
  loading = 'lazy',
  className,
  style,
}: PhotoProps) {
  const [state, setState] = useState<'loading' | 'loaded' | 'error'>(src ? 'loading' : 'error');
  useEffect(() => {
    setState(src ? 'loading' : 'error');
  }, [src]);

  const content = (
    <>
      {src && state !== 'error' ? (
        <img className="photo-img" src={src} alt={alt} loading={loading} onLoad={() => setState('loaded')} onError={() => setState('error')} />
      ) : null}
      {state === 'error' ? (
        <span className="photo-fallback" role={alt ? 'img' : undefined} aria-label={alt ? `${alt} (${unavailableText.toLocaleLowerCase('en-AU')})` : undefined}>
          <Icon icon={ImageOff} />
          <span aria-hidden={alt ? true : undefined}>{unavailableText}</span>
        </span>
      ) : null}
      {overlay ? <span className="overlay">{overlay}</span> : null}
    </>
  );
  const sizing: CSSProperties = { height, aspectRatio, ...style };
  if (onOpen) {
    return (
      <button
        type="button"
        className={cn('photo', className)}
        style={{ ...sizing, display: 'block', width: '100%', padding: 0, border: 0, cursor: 'zoom-in' }}
        data-state={state}
        onClick={onOpen}
        aria-label={openLabel}
      >
        {content}
      </button>
    );
  }
  return (
    <div className={cn('photo', className)} style={sizing} data-state={state}>
      {content}
    </div>
  );
}
