import { useId, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { CloudUpload } from 'lucide-react';
import { formatFileSize } from '../../format';
import { Icon, type IconComponent } from './Icon';

export type FileRejectionReason = 'type' | 'size' | 'count' | 'empty';

export interface FileRejection {
  file: File;
  reason: FileRejectionReason;
  message: string;
}

export interface DropZoneProps {
  /** Accepted MIME types or extensions, e.g. ['application/pdf', 'image/*', '.csv']. Empty accepts all. */
  accept?: readonly string[];
  /** Maximum size per file in bytes. */
  maxSize?: number;
  /** Maximum number of files per selection. Default 1 unless `multiple`. */
  maxFiles?: number;
  multiple?: boolean;
  disabled?: boolean;
  /** Called with the accepted files (never empty). */
  onFiles: (files: File[]) => void;
  /** Called with rejected files and their messages. */
  onReject?: (rejections: FileRejection[]) => void;
  title?: ReactNode;
  description?: ReactNode;
  icon?: IconComponent;
  /** Accessible name for the drop zone button. Default "Upload a file". */
  label?: string;
  /** Extra id(s) for aria-describedby (e.g. a Field hint). */
  describedBy?: string;
  className?: string;
}

function extensionOf(name: string): string {
  const index = name.lastIndexOf('.');
  return index >= 0 ? name.slice(index).toLowerCase() : '';
}

/** Checks a file against `accept` entries (MIME, MIME wildcard or extension). */
export function fileMatchesAccept(file: Pick<File, 'name' | 'type'>, accept: readonly string[] | undefined): boolean {
  if (!accept || accept.length === 0) return true;
  const type = (file.type || '').toLowerCase();
  const extension = extensionOf(file.name);
  return accept.some((rule) => {
    const value = rule.trim().toLowerCase();
    if (!value) return false;
    if (value.startsWith('.')) return extension === value;
    if (value.endsWith('/*')) return type.startsWith(value.slice(0, -1));
    return type === value;
  });
}

function describeAccept(accept: readonly string[]): string {
  return accept
    .map((rule) => {
      const value = rule.trim();
      if (value.startsWith('.')) return value.slice(1).toUpperCase();
      if (value === 'application/pdf') return 'PDF';
      if (value === 'image/*') return 'images';
      if (value.startsWith('image/')) return value.slice(6).toUpperCase();
      if (value === 'text/csv') return 'CSV';
      return value;
    })
    .join(', ');
}

/** Validates a selection; returns accepted files and rejections with Australian English messages. */
export function validateFiles(
  files: readonly File[],
  options: { accept?: readonly string[]; maxSize?: number; maxFiles?: number },
): { accepted: File[]; rejected: FileRejection[] } {
  const accepted: File[] = [];
  const rejected: FileRejection[] = [];
  const limit = options.maxFiles ?? Number.POSITIVE_INFINITY;
  for (const file of files) {
    if (!fileMatchesAccept(file, options.accept)) {
      rejected.push({ file, reason: 'type', message: `${file.name} isn’t an accepted file type. Use ${describeAccept(options.accept ?? [])}.` });
    } else if (file.size === 0) {
      rejected.push({ file, reason: 'empty', message: `${file.name} is empty.` });
    } else if (options.maxSize !== undefined && file.size > options.maxSize) {
      rejected.push({ file, reason: 'size', message: `${file.name} is larger than ${formatFileSize(options.maxSize)}.` });
    } else if (accepted.length >= limit) {
      rejected.push({ file, reason: 'count', message: `Select up to ${limit} ${limit === 1 ? 'file' : 'files'}.` });
    } else {
      accepted.push(file);
    }
  }
  return { accepted, rejected };
}

/** `.drop`: dashed upload target. Click, Enter or Space opens the file picker; files can be dropped. */
export function DropZone({
  accept,
  maxSize,
  maxFiles,
  multiple = false,
  disabled = false,
  onFiles,
  onReject,
  title = 'Drop a file here or browse',
  description,
  icon = CloudUpload,
  label,
  describedBy,
  className,
}: DropZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const depth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [rejections, setRejections] = useState<FileRejection[]>([]);
  const descriptionId = useId();
  const errorId = useId();

  const limit = maxFiles ?? (multiple ? undefined : 1);
  const constraints = [accept && accept.length ? describeAccept(accept) : null, maxSize !== undefined ? `up to ${formatFileSize(maxSize)}` : null]
    .filter(Boolean)
    .join(', ');

  const handleFiles = (list: FileList | null) => {
    if (!list || disabled) return;
    const { accepted, rejected } = validateFiles(Array.from(list), { accept, maxSize, maxFiles: limit });
    setRejections(rejected);
    if (rejected.length) onReject?.(rejected);
    if (accepted.length) onFiles(accepted);
  };

  const openPicker = () => {
    if (!disabled) inputRef.current?.click();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openPicker();
    }
  };

  const onDragEnter = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (disabled) return;
    depth.current += 1;
    setDragging(true);
  };
  const onDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    depth.current = Math.max(0, depth.current - 1);
    if (depth.current === 0) setDragging(false);
  };
  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    depth.current = 0;
    setDragging(false);
    handleFiles(event.dataTransfer?.files ?? null);
  };

  return (
    <div className={className}>
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || undefined}
        aria-label={label ?? 'Upload a file'}
        aria-describedby={[descriptionId, rejections.length ? errorId : null, describedBy].filter(Boolean).join(' ') || undefined}
        className="drop"
        data-dragging={dragging || undefined}
        data-invalid={rejections.length > 0 || undefined}
        onClick={openPicker}
        onKeyDown={onKeyDown}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        onDragOver={onDragOver}
        onDrop={onDrop}
      >
        <Icon icon={icon} />
        <b style={{ display: 'block' }}>{title}</b>
        <small id={descriptionId}>{description ?? (constraints ? `Accepted: ${constraints}` : 'Select a file to upload')}</small>
      </div>
      <input
        ref={inputRef}
        type="file"
        hidden
        tabIndex={-1}
        accept={accept?.join(',')}
        multiple={multiple}
        disabled={disabled}
        onChange={(event) => {
          handleFiles(event.target.files);
          event.target.value = '';
        }}
      />
      <div id={errorId} aria-live="polite">
        {rejections.length ? (
          <ul className="drop-list">
            {rejections.map((rejection, index) => (
              <li key={`${rejection.file.name}-${index}`} className="field-error" style={{ marginTop: 0 }}>
                {rejection.message}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

