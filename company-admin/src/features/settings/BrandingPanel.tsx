import { useRef, useState, type ChangeEvent } from 'react';
import { ImageUp, Trash2 } from 'lucide-react';
import { Alert, Button, ConfirmDialog, Panel, formatFileSize, useToast } from '@solara/ui';
import { useSettingsMutations, type CompanySettingsResponse } from './api';
import { StaleAlert, errorMessage, isStale } from './shared';

export const LOGO_MAX_BYTES = 2 * 1024 * 1024;
const LOGO_TYPES = ['image/png', 'image/jpeg'];

/** Client-side check before upload (the API checks the file content again). */
export function logoProblem(file: Pick<File, 'type' | 'size'>): string | null {
  if (!LOGO_TYPES.includes(file.type)) return 'Choose a PNG or JPEG image.';
  if (file.size > LOGO_MAX_BYTES) return `Choose an image of ${formatFileSize(LOGO_MAX_BYTES)} or less.`;
  if (file.size === 0) return 'This file is empty.';
  return null;
}

/** Company logo used on customer documents and the signing page (BRD p2). */
export function BrandingPanel({ settings, onReload, reloading }: { settings: CompanySettingsResponse; onReload: () => void; reloading: boolean }) {
  const toast = useToast();
  const { uploadLogo, removeLogo } = useSettingsMutations();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const { branding, canManage } = settings;

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    setError(null);
    const problem = logoProblem(file);
    if (problem) {
      setError(problem);
      return;
    }
    try {
      await uploadLogo.mutateAsync({ file, rowVersion: settings.profile.rowVersion });
      toast.success('Logo updated');
    } catch (err) {
      if (isStale(err)) setStale(true);
      else setError(errorMessage(err));
    }
  };

  const remove = async () => {
    try {
      await removeLogo.mutateAsync(settings.profile.rowVersion);
      toast.success('Logo removed');
    } catch (err) {
      if (isStale(err)) {
        setStale(true);
        return;
      }
      throw err;
    }
  };

  return (
    <Panel title="Branding" description="Your logo appears on customer documents, reports and the customer signing page.">
      <div className="stack">
        {stale ? <StaleAlert onReload={onReload} reloading={reloading} /> : null}
        <div className="row wrap" style={{ gap: 16, alignItems: 'center' }}>
          <div
            style={{ width: 160, height: 80, border: '1px solid var(--line, #d0d7de)', borderRadius: 8, display: 'grid', placeItems: 'center', background: '#fff', overflow: 'hidden' }}
          >
            {branding.hasLogo && branding.logoUrl ? (
              <img src={branding.logoUrl} alt={`${settings.profile.tradingName} logo`} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
            ) : (
              <small>No logo</small>
            )}
          </div>
          {canManage ? (
            <div className="stack" style={{ gap: 8 }}>
              <input
                ref={input}
                id="company-logo-file"
                type="file"
                accept="image/png,image/jpeg"
                className="sr-only"
                aria-describedby="company-logo-hint"
                onChange={(e) => void onFile(e)}
              />
              <div className="row wrap" style={{ gap: 8 }}>
                <Button icon={ImageUp} onClick={() => input.current?.click()} pending={uploadLogo.isPending} pendingLabel="Uploading…">
                  {branding.hasLogo ? 'Replace logo' : 'Upload logo'}
                </Button>
                {branding.hasLogo ? (
                  <Button variant="link" icon={Trash2} onClick={() => setConfirmRemove(true)}>
                    Remove logo
                  </Button>
                ) : null}
              </div>
              <small id="company-logo-hint">{`PNG or JPEG, up to ${formatFileSize(LOGO_MAX_BYTES)}. A wide logo on a white background works best.`}</small>
            </div>
          ) : null}
        </div>
        {error ? (
          <Alert tone="r" title="The logo wasn’t uploaded" onDismiss={() => setError(null)}>
            {error}
          </Alert>
        ) : null}
      </div>
      <ConfirmDialog
        open={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        onConfirm={remove}
        title="Remove the company logo?"
        description="New documents will show your trading name instead. Documents already issued keep the logo they were created with."
        confirmLabel="Remove logo"
        tone="danger"
        pending={removeLogo.isPending}
      />
    </Panel>
  );
}
