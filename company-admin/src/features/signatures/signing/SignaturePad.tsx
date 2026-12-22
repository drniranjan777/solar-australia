import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, type PointerEvent } from 'react';
import type { StrokePoint } from '../api';

export type Stroke = StrokePoint[];

export interface SignaturePadHandle {
  clear: () => void;
  /** PNG (data URL) of the drawing at CSS size on a white background, or null when the canvas is unavailable. */
  toPng: () => string | null;
}

interface Props {
  strokes: Stroke[];
  onChange: (strokes: Stroke[]) => void;
  disabled?: boolean;
  label: string;
  describedBy?: string;
}

/** The pad keeps at most this many points; the API refuses more (MAX_STROKE_POINTS). */
const MAX_POINTS = 3000;
const LINE_WIDTH = 2.5;
const INK = '#0b2530';

function draw(ctx: CanvasRenderingContext2D, strokes: Stroke[]): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = LINE_WIDTH;
  ctx.strokeStyle = INK;
  ctx.fillStyle = INK;
  for (const stroke of strokes) {
    if (stroke.length === 1) {
      ctx.beginPath();
      ctx.arc(stroke[0]!.x, stroke[0]!.y, LINE_WIDTH / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    stroke.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
  }
}

/**
 * M20 signature pad for touch, pen and mouse (Pointer Events). Points are in CSS pixels relative to
 * the pad; the drawing is redrawn when the pad resizes. Drawing is the essential input here, so the
 * pad has no keyboard alternative (WCAG 2.5.7 exception); its purpose is announced by `label`.
 */
export const SignaturePad = forwardRef<SignaturePadHandle, Props>(function SignaturePad({ strokes, onChange, disabled, label, describedBy }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokesRef = useRef<Stroke[]>(strokes);
  const active = useRef<number | null>(null);
  strokesRef.current = strokes;

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(rect.width * ratio));
    const height = Math.max(1, Math.round(rect.height * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    draw(ctx, strokesRef.current);
  }, []);

  useEffect(() => {
    redraw();
  }, [strokes, redraw]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => redraw());
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [redraw]);

  useImperativeHandle(
    ref,
    () => ({
      clear: () => onChange([]),
      toPng: () => {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        const rect = canvas.getBoundingClientRect();
        const out = document.createElement('canvas');
        out.width = Math.max(1, Math.round(rect.width));
        out.height = Math.max(1, Math.round(rect.height));
        const ctx = out.getContext('2d');
        if (!ctx) return null;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, out.width, out.height);
        draw(ctx, strokesRef.current);
        try {
          return out.toDataURL('image/png');
        } catch {
          return null;
        }
      },
    }),
    [onChange],
  );

  const pointOf = (e: PointerEvent<HTMLCanvasElement>): StrokePoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    const point: StrokePoint = { x: Math.round((e.clientX - rect.left) * 10) / 10, y: Math.round((e.clientY - rect.top) * 10) / 10, t: Math.round(e.timeStamp) };
    if (e.pointerType === 'pen' && e.pressure > 0) point.pressure = Math.round(e.pressure * 100) / 100;
    return point;
  };

  const totalPoints = () => strokesRef.current.reduce((n, s) => n + s.length, 0);

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (disabled || active.current !== null) return;
    e.preventDefault();
    active.current = e.pointerId;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    onChange([...strokesRef.current, [pointOf(e)]]);
  };

  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (disabled || active.current !== e.pointerId) return;
    if (totalPoints() >= MAX_POINTS) return;
    const current = strokesRef.current;
    const last = current.at(-1);
    if (!last) return;
    onChange([...current.slice(0, -1), [...last, pointOf(e)]]);
  };

  const end = (e: PointerEvent<HTMLCanvasElement>) => {
    if (active.current !== e.pointerId) return;
    active.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={label}
      aria-describedby={describedBy}
      aria-disabled={disabled || undefined}
      data-testid="signature-pad"
      className="block h-[200px] w-full rounded-lg border border-[var(--line,#cfdadf)] bg-white"
      style={{ touchAction: 'none', cursor: disabled ? 'not-allowed' : 'crosshair' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onPointerLeave={end}
    />
  );
});

/** Same rule as the API (signing.signatureMinInk). */
export function meetsMinimumInk(strokes: Stroke[], rule: { minStrokes: number; minPathPx: number; minBoxWidthPx: number; minBoxHeightPx: number } | null): boolean {
  if (!rule) return strokes.some((s) => s.length > 1);
  let length = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const stroke of strokes) {
    stroke.forEach((p, i) => {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
      if (i > 0) length += Math.hypot(p.x - stroke[i - 1]!.x, p.y - stroke[i - 1]!.y);
    });
  }
  if (!Number.isFinite(minX)) return false;
  return (strokes.length >= rule.minStrokes || length >= rule.minPathPx) && maxX - minX >= rule.minBoxWidthPx && maxY - minY >= rule.minBoxHeightPx;
}
