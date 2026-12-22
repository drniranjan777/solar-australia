import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertTriangle, CircleCheck, Info, X } from 'lucide-react';
import { cn } from '../../cn';
import { Portal } from '../../internal/Portal';
import { Icon, type IconComponent } from '../display/Icon';

export type ToastKind = 'success' | 'info' | 'warning' | 'error';

export interface ToastOptions {
  /** Bold first line. */
  title?: ReactNode;
  /** Main message ("Draft SL-1048 saved."). */
  message: ReactNode;
  kind?: ToastKind;
  /** Auto-dismiss delay in ms; `null` keeps the toast until dismissed. Defaults to the provider duration. */
  duration?: number | null;
  /** Optional action, e.g. { label: 'Undo', onAction } (spec: Undo for 10 s). */
  action?: { label: string; onAction: () => void };
  /** Stable id to replace an existing toast instead of stacking a duplicate. */
  id?: string;
}

interface ToastRecord extends Required<Pick<ToastOptions, 'message' | 'kind'>> {
  id: string;
  title?: ReactNode;
  duration: number | null;
  action?: ToastOptions['action'];
}

export interface ToastApi {
  /** Shows a toast and returns its id. */
  show: (options: ToastOptions) => string;
  success: (message: ReactNode, options?: Omit<ToastOptions, 'message' | 'kind'>) => string;
  info: (message: ReactNode, options?: Omit<ToastOptions, 'message' | 'kind'>) => string;
  warning: (message: ReactNode, options?: Omit<ToastOptions, 'message' | 'kind'>) => string;
  error: (message: ReactNode, options?: Omit<ToastOptions, 'message' | 'kind'>) => string;
  dismiss: (id: string) => void;
  clear: () => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const KIND_TONE: Record<ToastKind, { tone: 'g' | 'b' | 'y' | 'r'; icon: IconComponent }> = {
  success: { tone: 'g', icon: CircleCheck },
  info: { tone: 'b', icon: Info },
  warning: { tone: 'y', icon: AlertTriangle },
  error: { tone: 'r', icon: AlertTriangle },
};

export type ToastPlacement = 'bottom-right' | 'top-right' | 'bottom-left' | 'top-center';

export interface ToastProviderProps {
  children: ReactNode;
  /** Default auto-dismiss delay. 5 s (company-admin-3; super-admin-1 §0.6). */
  duration?: number;
  /** Default bottom-right (company-admin-3). */
  placement?: ToastPlacement;
  /** Maximum toasts on screen; older ones are removed first. */
  limit?: number;
}

let toastCounter = 0;

/** Provides `useToast()`. Mount once near the app root (inside the router if toasts contain links). */
export function ToastProvider({ children, duration = 5000, placement = 'bottom-right', limit = 4 }: ToastProviderProps) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const show = useCallback(
    (options: ToastOptions) => {
      toastCounter += 1;
      const id = options.id ?? `toast-${toastCounter}`;
      const record: ToastRecord = {
        id,
        title: options.title,
        message: options.message,
        kind: options.kind ?? 'info',
        duration: options.duration === undefined ? duration : options.duration,
        action: options.action,
      };
      setToasts((current) => [...current.filter((toast) => toast.id !== id), record].slice(-limit));
      return id;
    },
    [duration, limit],
  );

  const api = useMemo<ToastApi>(
    () => ({
      show,
      success: (message, options) => show({ ...options, message, kind: 'success' }),
      info: (message, options) => show({ ...options, message, kind: 'info' }),
      warning: (message, options) => show({ ...options, message, kind: 'warning' }),
      error: (message, options) => show({ ...options, message, kind: 'error' }),
      dismiss,
      clear: () => setToasts([]),
    }),
    [show, dismiss],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <Portal>
        <section className="toast-region" data-placement={placement} aria-label="Notifications" role="status" aria-live="polite" aria-relevant="additions text">
          {toasts.map((toast) => (
            <ToastItem key={toast.id} toast={toast} onDismiss={dismiss} />
          ))}
        </section>
      </Portal>
    </ToastContext.Provider>
  );
}

function ToastItem({ toast, onDismiss }: { toast: ToastRecord; onDismiss: (id: string) => void }) {
  const { tone, icon } = KIND_TONE[toast.kind];
  const [paused, setPaused] = useState(false);
  const remaining = useRef(toast.duration ?? 0);
  const startedAt = useRef(0);

  useEffect(() => {
    remaining.current = toast.duration ?? 0;
  }, [toast.duration]);

  useEffect(() => {
    if (toast.duration === null || paused) return undefined;
    startedAt.current = Date.now();
    const timer = window.setTimeout(() => onDismiss(toast.id), Math.max(0, remaining.current));
    return () => {
      window.clearTimeout(timer);
      remaining.current -= Date.now() - startedAt.current;
    };
  }, [paused, toast.duration, toast.id, onDismiss]);

  return (
    <div
      className="toast"
      data-kind={toast.kind}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false);
      }}
    >
      <span className={cn('mark sm', tone)} aria-hidden="true">
        <Icon icon={icon} />
      </span>
      <div className="toast-body">
        {toast.title ? <b>{toast.title}</b> : null}
        <span>{toast.message}</span>
        {toast.action ? (
          <div>
            <button
              type="button"
              className="btn link"
              onClick={() => {
                toast.action?.onAction();
                onDismiss(toast.id);
              }}
            >
              {toast.action.label}
            </button>
          </div>
        ) : null}
      </div>
      <button type="button" className="iconbtn sm" aria-label="Dismiss notification" onClick={() => onDismiss(toast.id)}>
        <Icon icon={X} />
      </button>
    </div>
  );
}

/** Toast API: const toast = useToast(); toast.success('Draft SL-1048 saved.'). Requires <ToastProvider>. */
export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast must be used inside <ToastProvider>.');
  return api;
}
