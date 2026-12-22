import type { CSSProperties, ReactNode } from 'react';
import { AlertCircle, ArrowLeft, Inbox, Lock, RefreshCcw, SearchX } from 'lucide-react';
import { cn } from '../../cn';
import { ButtonLink, Button } from '../actions/Button';
import { Alert } from './Alert';
import { type IconComponent } from './Icon';
import { Mark } from './Mark';
import type { Tone } from './tone';

// ---------------------------------------------------------------------------------------------
// Skeletons
// ---------------------------------------------------------------------------------------------

export interface SkeletonProps {
  className?: string;
  style?: CSSProperties;
  width?: number | string;
  height?: number | string;
  circle?: boolean;
}

/** Grey shimmering placeholder (animation stops for reduced motion). Hidden from assistive technology. */
export function Skeleton({ className, style, width, height, circle }: SkeletonProps) {
  return <span aria-hidden="true" className={cn('skeleton', circle && 'circle', className)} style={{ width, height, ...style }} />;
}

/** Several text-line skeletons with a final shorter line. */
export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <span className={cn('stack', className)} style={{ gap: 9 }} aria-hidden="true">
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton key={index} style={{ width: index === lines - 1 ? '62%' : '100%' }} />
      ))}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------
// Empty state
// ---------------------------------------------------------------------------------------------

export interface EmptyStateProps {
  title: ReactNode;
  description?: ReactNode;
  icon?: IconComponent;
  tone?: Tone;
  /** Buttons ("Create job", "Clear filters"). */
  actions?: ReactNode;
  compact?: boolean;
  headingLevel?: 2 | 3;
  className?: string;
}

/** Centred mark, title, description and actions for lists with no records. */
export function EmptyState({ title, description, icon = Inbox, tone = 'n', actions, compact, headingLevel = 3, className }: EmptyStateProps) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <div className={cn('empty-state', compact && 'compact', className)}>
      <Mark icon={icon} tone={tone} />
      <Heading>{title}</Heading>
      {description ? <p>{description}</p> : null}
      {actions ? <div className="action">{actions}</div> : null}
    </div>
  );
}

/** Empty state for a search or filter with no matches. */
export function NoResultsState({ onClear, description = 'Try a different search or clear the filters.', className }: { onClear?: () => void; description?: ReactNode; className?: string }) {
  return (
    <EmptyState
      icon={SearchX}
      title="No matching records"
      description={description}
      className={className}
      actions={onClear ? <Button onClick={onClear}>Clear filters</Button> : undefined}
    />
  );
}

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

/**
 * Error shape from the API (docs/CONVENTIONS.md: `{ statusCode, code, message, requestId,
 * retryReference }`, ApiError in @solara/api-client uses `status`). Both spellings are accepted.
 */
export interface ApiErrorLike {
  status?: number;
  statusCode?: number;
  code?: string;
  message?: string;
  requestId?: string;
  correlationId?: string;
  retryReference?: string;
}

export function errorStatus(error: ApiErrorLike | null | undefined): number | undefined {
  return error?.status ?? error?.statusCode;
}

export function errorReference(error: ApiErrorLike | null | undefined): string | undefined {
  return error?.requestId ?? error?.correlationId;
}

export interface ErrorStateProps {
  error?: ApiErrorLike | null;
  /** What failed to load, for "We couldn't load {thing}." (e.g. "companies"). */
  thing?: string;
  /** Overrides the derived title. */
  title?: ReactNode;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}

/**
 * Panel-level load failure (spec §0.6): Alert r "We couldn't load {thing}." + "Reference {id}" +
 * "Try again". 503 shows "Service temporarily unavailable. Try again shortly." with the retry
 * reference. One failing panel never blanks the page.
 */
export function ErrorState({ error, thing = 'this information', title, onRetry, retrying = false, className }: ErrorStateProps) {
  const status = errorStatus(error);
  const unavailable = status === 503;
  const heading = title ?? (unavailable ? 'Service temporarily unavailable. Try again shortly.' : `We couldn’t load ${thing}.`);
  const reference = unavailable ? (error?.retryReference ?? errorReference(error)) : errorReference(error);
  return (
    <Alert
      tone="r"
      icon={AlertCircle}
      title={heading}
      className={className}
      actions={
        onRetry ? (
          <Button icon={RefreshCcw} onClick={onRetry} pending={retrying} pendingLabel="Trying again…">
            Try again
          </Button>
        ) : undefined
      }
    >
      {reference ? <small className="reference">Reference {reference}</small> : null}
    </Alert>
  );
}

export interface StaleDataAlertProps {
  /** Name of the person who saved the newer version. */
  updatedBy?: string;
  /** Formatted time of the newer version ("14:12 AEDT"). */
  updatedAt?: string;
  onReload: () => void;
  className?: string;
}

/** 409 version conflict (spec §0.6): Alert y "Updated by someone else" + "Reload". Local edits stay visible. */
export function StaleDataAlert({ updatedBy, updatedAt, onReload, className }: StaleDataAlertProps) {
  const detail =
    updatedBy && updatedAt
      ? `${updatedBy} saved a newer version at ${updatedAt}. Reload to continue.`
      : updatedBy
        ? `${updatedBy} saved a newer version. Reload to continue.`
        : 'A newer version was saved. Reload to continue.';
  return (
    <Alert tone="y" title="Updated by someone else" live="polite" className={className} actions={<Button icon={RefreshCcw} onClick={onReload}>Reload</Button>}>
      {detail}
    </Alert>
  );
}

export interface PageStateProps {
  /** Where the back button goes. */
  backTo: string;
  backLabel?: string;
  className?: string;
}

/** 403 page (spec §0.6): Mark n lock + "You don't have access to this page" + "Back to dashboard". */
export function AccessDeniedState({ backTo, backLabel = 'Back to dashboard', className }: PageStateProps) {
  return (
    <div className={cn('panel', className)}>
      <EmptyState
        icon={Lock}
        title={'You don’t have access to this page'}
        description="Ask an administrator if you need this permission."
        headingLevel={2}
        actions={
          <ButtonLink to={backTo} icon={ArrowLeft}>
            {backLabel}
          </ButtonLink>
        }
      />
    </div>
  );
}

/** 404 page (spec §0.6): "We can't find this record." + back to the list. */
export function NotFoundState({ backTo, backLabel = 'Back to the list', className }: PageStateProps) {
  return (
    <div className={cn('panel', className)}>
      <EmptyState
        icon={SearchX}
        title={'We can’t find this record.'}
        description="It may have been removed, or the link may be incorrect."
        headingLevel={2}
        actions={
          <ButtonLink to={backTo} icon={ArrowLeft}>
            {backLabel}
          </ButtonLink>
        }
      />
    </div>
  );
}
