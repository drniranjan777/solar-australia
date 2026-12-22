import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Plus } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import { Alert, Button, EmptyState, ErrorState, Field, Modal, Page, PageHeading, Panel, Select, Table, TextInput, Textarea, formatDate, useToast, type TableColumn } from '@solara/ui';
import { useTermsActions, useTermsList, type TermsSummary } from './api';
import { READINESS_MANAGE, SettingsTabs, StatePill, firstErrors } from './shared';

// Enum values of terms_documents.kind / audience (schema/platform.ts TERMS_DOCUMENT_KINDS, TERMS_AUDIENCES).
export const TERMS_KIND_OPTIONS = [
  { value: 'terms_of_use', label: 'Terms of use' },
  { value: 'privacy_notice', label: 'Privacy notice' },
];
export const TERMS_AUDIENCE_OPTIONS = [
  { value: 'all', label: 'Everyone' },
  { value: 'platform_staff', label: 'Platform staff' },
  { value: 'company_users', label: 'Company users' },
  { value: 'field_users', label: 'Field users' },
];
/** Customers (the signing page notice, BRD p14-45) is offered only for a privacy notice; the database refuses it for other kinds. */
export const CUSTOMER_AUDIENCE_OPTION = { value: 'customers', label: 'Customers (signing page)' };

export function audienceOptions(kind: string) {
  return kind === 'privacy_notice' ? [...TERMS_AUDIENCE_OPTIONS, CUSTOMER_AUDIENCE_OPTION] : TERMS_AUDIENCE_OPTIONS;
}

function NewDraftModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const navigate = useNavigate();
  const { create } = useTermsActions();
  const [kind, setKind] = useState('terms_of_use');
  const [audience, setAudience] = useState('all');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const submit = async () => {
    setErrors({});
    setFormError(null);
    try {
      const created = await create.mutateAsync({ kind, audience, title: title.trim() || undefined, body: body.trim() ? body : undefined });
      toast.success(`Draft v${created.versionNo} created`);
      navigate(`/settings/terms/${created.id}`);
    } catch (error) {
      if (isApiError(error, 'DRAFT_EXISTS')) {
        const draftId = (error.details as { draftId?: string } | undefined)?.draftId;
        if (draftId) return navigate(`/settings/terms/${draftId}`);
      }
      if (isApiError(error) && Object.keys(error.fieldErrors).length) return setErrors(firstErrors(error.fieldErrors));
      setFormError(isApiError(error) ? error.message : 'Something went wrong. Try again.');
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      busy={create.isPending}
      size="lg"
      title="New terms version"
      description="Leave the text blank to start from the published version."
      footer={
        <>
          <Button onClick={onClose} disabled={create.isPending}>
            Cancel
          </Button>
          <Button variant="primary" icon={Plus} onClick={() => void submit()} pending={create.isPending}>
            Create draft
          </Button>
        </>
      }
    >
      <div className="stack">
        {formError ? <Alert tone="r">{formError}</Alert> : null}
        <div className="grid" style={{ ['--cols' as string]: 2 }}>
          <Field label="Document" name="kind" required>
            <Select
              options={TERMS_KIND_OPTIONS}
              value={kind}
              onChange={(ev) => {
                setKind(ev.target.value);
                if (ev.target.value !== 'privacy_notice' && audience === 'customers') setAudience('all');
              }}
            />
          </Field>
          <Field label="Audience" name="audience" required>
            <Select options={audienceOptions(kind)} value={audience} onChange={(ev) => setAudience(ev.target.value)} />
          </Field>
        </div>
        <Field label="Title" name="title" optional error={errors.title}>
          <TextInput value={title} maxLength={200} onChange={(ev) => setTitle(ev.target.value)} />
        </Field>
        <Field label="Text" name="body" optional error={errors.body}>
          <Textarea rows={8} value={body} onChange={(ev) => setBody(ev.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

/** Terms of use versions (BRD p2-52; `/settings/terms`). */
export default function TermsPage() {
  const navigate = useNavigate();
  const list = useTermsList();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const canManage = useCan(READINESS_MANAGE);
  const [creating, setCreating] = useState(false);

  const columns: TableColumn<TermsSummary>[] = [
    {
      id: 'title',
      header: 'Version',
      cell: (t) => (
        <div>
          <b>
            {t.title} v{t.versionNo}
          </b>
          <br />
          <small className="muted">
            {t.kindLabel} • {t.audienceLabel}
          </small>
        </div>
      ),
    },
    { id: 'effective', header: 'Effective', cell: (t) => (t.effectiveFrom ? formatDate(t.effectiveFrom, { timeZone }) : '—') },
    { id: 'accepted', header: 'Acceptances', cell: (t) => String(t.acceptanceCount) },
    { id: 'reaccept', header: 'Re-acceptance', cell: (t) => (t.requiresReacceptance ? 'Required' : 'Not required') },
    { id: 'status', header: 'Status', cell: (t) => <StatePill status={t.status} /> },
  ];

  return (
    <Page>
      <PageHeading
        title="Terms of use"
        description="Versioned terms people accept. Published text is fixed with its fingerprint."
        actions={
          canManage ? (
            <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>
              New version
            </Button>
          ) : null
        }
      />
      <SettingsTabs />
      {list.data?.publicationGateEnforced ? <Alert tone="b">Publishing needs an approved release readiness item that covers the exact text.</Alert> : null}
      <Panel title="Versions" flush>
        {list.isError ? (
          <ErrorState error={list.error} thing="terms versions" onRetry={() => void list.refetch()} />
        ) : (
          <Table
            caption="Terms versions"
            columns={columns}
            rows={list.data?.items ?? []}
            getRowId={(t) => t.id}
            getRowHref={(t) => `/settings/terms/${t.id}`}
            onRowClick={(t) => navigate(`/settings/terms/${t.id}`)}
            loading={list.isPending}
            empty={<EmptyState title="No terms versions yet." compact />}
          />
        )}
      </Panel>
      {creating ? <NewDraftModal onClose={() => setCreating(false)} /> : null}
    </Page>
  );
}
