import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Skeleton } from '@solara/ui';

export interface QrCodeProps {
  /** Text to encode (an otpauth:// URI). */
  value: string;
  /** Rendered size in px. */
  size?: number;
  alt: string;
}

/** Renders a QR code as an SVG image (no canvas needed); a skeleton shows while it is generated. */
export function QrCode({ value, size = 184, alt }: QrCodeProps) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setSrc(null);
    setFailed(false);
    QRCode.toString(value, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 })
      .then((svg) => {
        if (!cancelled) setSrc(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [value]);

  if (failed) return <p className="mut">We couldn’t draw the QR code. Enter the key below instead.</p>;
  if (!src) return <Skeleton width={size} height={size} />;
  return <img src={src} alt={alt} width={size} height={size} style={{ border: '1px solid var(--color-border)', borderRadius: 11, background: 'white' }} data-testid="mfa-qr" />;
}
