import { useState } from 'react';
import { CircleAlert, CircleCheck, CloudUpload, LoaderCircle } from 'lucide-react';
import { useApiClient } from '@solara/api-client/react';
import { isApiError } from '@solara/api-client';
import { DateInput, DropZone, Field, Pill, Select, TextInput } from '@solara/ui';
import { uploadCredentialDocument, type CredentialScope, type CredentialType } from './api';
import { AU_STATE_OPTIONS, CREDENTIAL_TYPE_LABELS, SCOPE_OPTIONS } from './labels';

export const DOCUMENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;

/** Editable credential (C25 credential block). `fileId` is a verified upload. */
export interface CredentialDraft {
  type: CredentialType;
  number: string;
  scope: CredentialScope | '';
  state: string;
  expiresOn: string;
  status: 'pending' | 'verified';
  fileId: string | null;
  fileName: string | null;
}

export type CredentialErrors = Partial<Record<'number' | 'scope' | 'state' | 'expiresOn' | 'status' | 'file', string>>;

export function emptyCredential(type: CredentialType): CredentialDraft {
  return { type, number: '', scope: '', state: '', expiresOn: '', status: 'pending', fileId: null, fileName: null };
}

export function needsScope(type: CredentialType): boolean {
  return type === 'cec_installer' || type === 'cec_designer';
}

/** Client checks mirroring the API (CredentialInputDto and the verification rules). */
export function validateCredential(draft: CredentialDraft, today: string): CredentialErrors {
  const errors: CredentialErrors = {};
  const number = draft.number.trim();
  if (number.length < 2 || number.length > 40) errors.number = 'Enter the accreditation or licence number (2 to 40 characters).';
  else if (!/^[A-Za-z0-9][A-Za-z0-9 ./-]*$/.test(number)) errors.number = 'Use letters, numbers, spaces, dots, slashes and hyphens only.';
  if (needsScope(draft.type) && !draft.scope) errors.scope = 'Choose the accreditation scope.';
  if (draft.type === 'electrical_licence' && !draft.state) errors.state = 'Choose the state that issued the licence.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.expiresOn)) errors.expiresOn = 'Enter the expiry date as DD/MM/YYYY.';
  else if (draft.expiresOn < today) errors.expiresOn = 'This credential has already expired.';
  else if (draft.status === 'verified' && draft.expiresOn <= today) errors.expiresOn = 'Only a credential that expires after today can be verified.';
  if (draft.status === 'verified' && !draft.fileId) errors.file = 'Upload the credential document before verifying it.';
  return errors;
}

export function toCredentialInput(draft: CredentialDraft) {
  return {
    type: draft.type,
    number: draft.number.trim(),
    scope: needsScope(draft.type) ? (draft.scope as CredentialScope) : null,
    state: draft.type === 'electrical_licence' ? draft.state : null,
    expiresOn: draft.expiresOn,
    status: draft.status,
    fileId: draft.fileId,
  };
}

type ScanState = { kind: 'idle' } | { kind: 'scanning'; fileName: string } | { kind: 'clean'; fileName: string } | { kind: 'rejected'; message: string };

/**
 * Accreditation, scope or state, expiry, verification status and the document upload. The upload runs
 * at once (POST /files/uploads, PUT, complete) and shows Scanning…, Clean or Rejected.
 */
export function CredentialFields({
  draft,
  onChange,
  errors,
  canVerify,
  idPrefix,
  verifiedNote,
}: {
  draft: CredentialDraft;
  onChange: (next: CredentialDraft) => void;
  errors: CredentialErrors;
  canVerify: boolean;
  idPrefix: string;
  /** "Verified by Nina Patel • 15 Dec 2026" for an existing credential. */
  verifiedNote?: string | null;
}) {
  const client = useApiClient();
  const [scan, setScan] = useState<ScanState>(draft.fileId && draft.fileName ? { kind: 'clean', fileName: draft.fileName } : { kind: 'idle' });
  const set = (patch: Partial<CredentialDraft>) => onChange({ ...draft, ...patch });
  const label = CREDENTIAL_TYPE_LABELS[draft.type];

  const upload = async (file: File) => {
    setScan({ kind: 'scanning', fileName: file.name });
    set({ fileId: null, fileName: null });
    try {
      const result = await uploadCredentialDocument(client, file);
      if (result.scanStatus === 'clean') {
        setScan({ kind: 'clean', fileName: file.name });
        onChange({ ...draft, fileId: result.fileId, fileName: file.name });
      } else {
        setScan({ kind: 'rejected', message: result.failureReason ?? 'This file was rejected by the security scan.' });
      }
    } catch (error) {
      setScan({ kind: 'rejected', message: isApiError(error) ? error.message : 'The upload failed. Try again.' });
    }
  };

  const fileDescription =
    scan.kind === 'scanning' ? (
      <Pill tone="b" icon={LoaderCircle} spin>
        Scanning {scan.fileName}…
      </Pill>
    ) : scan.kind === 'clean' ? (
      <Pill tone="g" icon={CircleCheck}>
        Clean • {scan.fileName}
      </Pill>
    ) : scan.kind === 'rejected' ? (
      <Pill tone="r" icon={CircleAlert}>
        Rejected • {scan.message}
      </Pill>
    ) : (
      verifiedNote ?? 'Drag a PDF or image here, or browse • Max 10 MB'
    );

  return (
    <fieldset className="stack">
      <legend className="font-semibold">{label}</legend>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label={draft.type === 'electrical_licence' ? 'Licence number' : 'Accreditation'} name={`${idPrefix}-number`} required error={errors.number}>
          <TextInput value={draft.number} maxLength={40} autoComplete="off" onChange={(e) => set({ number: e.target.value })} />
        </Field>
        {needsScope(draft.type) ? (
          <Field label="Scope" name={`${idPrefix}-scope`} required error={errors.scope}>
            <Select value={draft.scope} placeholder="Choose a scope" options={SCOPE_OPTIONS} onChange={(e) => set({ scope: e.target.value as CredentialScope })} />
          </Field>
        ) : draft.type === 'electrical_licence' ? (
          <Field label="Issuing state" name={`${idPrefix}-state`} required error={errors.state}>
            <Select value={draft.state} placeholder="Choose a state" options={AU_STATE_OPTIONS} onChange={(e) => set({ state: e.target.value })} />
          </Field>
        ) : (
          <span />
        )}
        <Field label="Expiry" name={`${idPrefix}-expiresOn`} required error={errors.expiresOn}>
          <DateInput value={draft.expiresOn} onChange={(value) => set({ expiresOn: value })} />
        </Field>
        <Field
          label="Verification status"
          name={`${idPrefix}-status`}
          error={errors.status}
          hint={canVerify ? undefined : 'Someone with “Verify credentials” confirms it later.'}
        >
          <Select
            value={draft.status}
            disabled={!canVerify}
            options={[
              { value: 'pending', label: 'Pending verification' },
              { value: 'verified', label: 'Verified' },
            ]}
            onChange={(e) => set({ status: e.target.value as 'pending' | 'verified' })}
          />
        </Field>
      </div>
      <DropZone
        accept={DOCUMENT_TYPES}
        maxSize={DOCUMENT_MAX_BYTES}
        icon={CloudUpload}
        title="Credential document"
        label={`Upload the ${label.toLowerCase()} document`}
        description={fileDescription}
        disabled={scan.kind === 'scanning'}
        onFiles={(files) => {
          if (files[0]) void upload(files[0]);
        }}
        onReject={(rejections) => setScan({ kind: 'rejected', message: rejections[0]?.message ?? 'Upload a PDF, JPG or PNG up to 10 MB.' })}
      />
      {errors.file ? (
        <p className="text-[var(--r)]" role="alert">
          {errors.file}
        </p>
      ) : null}
    </fieldset>
  );
}
