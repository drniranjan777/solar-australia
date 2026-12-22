import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router';
import { Plus, Save, Trash2, Upload } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ConfirmDialog,
  ErrorState,
  Field,
  KeyValue,
  KeyValueList,
  NotFoundState,
  Page,
  PageHeading,
  Panel,
  Pill,
  Skeleton,
  StaleDataAlert,
  StatusPill,
  TextInput,
  Textarea,
  errorStatus,
  formatDateTime,
  useDebouncedValue,
  useToast,
} from '@solara/ui';
import { useTemplate, useTemplateActions, type TemplateContent, type TemplateDetail, type TemplatePreview } from './api';

type Content = Required<TemplateContent>;

function contentOf(detail: TemplateDetail): Content {
  const v = detail.draft ?? detail.published;
  return { title: v?.title ?? '', body: v?.body ?? '', smsText: v?.smsText ?? '', pushText: v?.pushText ?? '', ctaLabel: v?.ctaLabel ?? '' };
}

function payload(c: Content): TemplateContent {
  return { title: c.title, body: c.body, smsText: c.smsText || undefined, pushText: c.pushText || undefined, ctaLabel: c.ctaLabel || undefined };
}

const LIMITS = { title: 120, body: 1000, smsText: 320, pushText: 178, ctaLabel: 24 } as const;

function Editor({ detail, onReload }: { detail: TemplateDetail; onReload: () => void }) {
  const toast = useToast();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const { preview, saveDraft, discardDraft, publish } = useTemplateActions(detail.key);
  const [content, setContent] = useState<Content>(() => contentOf(detail));
  const [saved, setSaved] = useState<Content>(() => contentOf(detail));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [focus, setFocus] = useState<keyof Content>('body');
  const [publishOpen, setPublishOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [result, setResult] = useState<TemplatePreview | null>(null);
  const debounced = useDebouncedValue(content, 400);
  const dirty = JSON.stringify(content) !== JSON.stringify(saved);
  const canManage = detail.canManage;
  const showSms = detail.channels.includes('sms') || !!content.smsText;
  const showPush = detail.channels.includes('push') || !!content.pushText;

  useEffect(() => {
    const next = contentOf(detail);
    setContent(next);
    setSaved(next);
  }, [detail]);

  // Live preview of the unsaved wording (BRD p12 S17-A); nothing is stored.
  const { mutate } = preview;
  useEffect(() => {
    mutate(payload(debounced), { onSuccess: setResult });
  }, [debounced, mutate]);

  const set = (field: keyof Content, value: string) => setContent((c) => ({ ...c, [field]: value }));
  const insert = (token: string) => setContent((c) => ({ ...c, [focus]: `${c[focus]}${c[focus] && !c[focus].endsWith(' ') ? ' ' : ''}${token}` }));

  const handleError = (error: unknown) => {
    if (isApiError(error, 'STALE_VERSION')) return setStale(true);
    if (isApiError(error) && Object.keys(error.fieldErrors).length) {
      setFieldErrors(Object.fromEntries(Object.entries(error.fieldErrors).map(([k, v]) => [k, v[0] ?? ''])));
      setFormError(error.message);
      return;
    }
    setFormError(isApiError(error) ? error.message : 'Something went wrong. Try again.');
  };

  const save = async () => {
    setFieldErrors({});
    setFormError(null);
    try {
      await saveDraft.mutateAsync({ ...payload(content), rowVersion: detail.draft?.rowVersion ?? 0 });
      toast.success('Draft saved');
    } catch (error) {
      handleError(error);
    }
  };

  const problems = result?.problems ?? [];
  const version = detail.draft ?? detail.published;

  return (
    <>
      <PageHeading
        title={detail.name}
        description={detail.description ?? undefined}
        back={{ to: '/communications', label: 'Back to Email & SMS' }}
        meta={
          <>
            {detail.published ? <StatusPill domain="templateVersion" value="published" params={{ label: `Published v${detail.published.versionNo}` }} /> : null}
            {detail.draft ? <StatusPill domain="templateVersion" value="draft" params={{ label: `Draft v${detail.draft.versionNo}` }} /> : null}
          </>
        }
        actions={
          canManage ? (
            <>
              {detail.draft ? (
                <Button icon={Trash2} onClick={() => setDiscardOpen(true)} disabled={saveDraft.isPending}>
                  Discard draft
                </Button>
              ) : null}
              <Button icon={Save} onClick={() => void save()} pending={saveDraft.isPending} pendingLabel="Saving…" disabled={!dirty}>
                Save draft
              </Button>
              <Button variant="primary" icon={Upload} onClick={() => setPublishOpen(true)} disabled={!detail.draft || dirty || problems.length > 0}>
                Publish
              </Button>
            </>
          ) : null
        }
      />
      {stale ? (
        <StaleDataAlert
          onReload={() => {
            setStale(false);
            onReload();
          }}
        />
      ) : null}
      {formError ? <Alert tone="r">{formError}</Alert> : null}
      {detail.draft && dirty ? <Alert tone="y">You have unsaved changes. Save the draft before publishing.</Alert> : null}
      <div className="grid" style={{ gridTemplateColumns: '1.4fr 1fr' }}>
        <div className="stack">
          <Panel title="Wording" description="Use {{variables}} from the list. Published versions are frozen; changes create a new version.">
            <div className="stack">
              <Field label="Title / subject" name="title" required error={fieldErrors.title}>
                <TextInput value={content.title} maxLength={LIMITS.title} disabled={!canManage} onFocus={() => setFocus('title')} onChange={(ev) => set('title', ev.target.value)} />
              </Field>
              <Field label="Message" name="body" required error={fieldErrors.body}>
                <Textarea rows={6} value={content.body} maxLength={LIMITS.body} showCount disabled={!canManage} onFocus={() => setFocus('body')} onChange={(ev) => set('body', ev.target.value)} />
              </Field>
              {showSms ? (
                <Field label="SMS text" name="smsText" error={fieldErrors.smsText} hint={result?.smsLength != null ? `${result.smsLength} characters • ${result.smsParts} part${result.smsParts === 1 ? '' : 's'} with sample values` : undefined}>
                  <Textarea rows={3} value={content.smsText} maxLength={LIMITS.smsText} showCount disabled={!canManage} onFocus={() => setFocus('smsText')} onChange={(ev) => set('smsText', ev.target.value)} />
                </Field>
              ) : null}
              {showPush ? (
                <Field label="App notification text" name="pushText" error={fieldErrors.pushText}>
                  <Textarea rows={2} value={content.pushText} maxLength={LIMITS.pushText} showCount disabled={!canManage} onFocus={() => setFocus('pushText')} onChange={(ev) => set('pushText', ev.target.value)} />
                </Field>
              ) : null}
              {detail.hasCta || content.ctaLabel ? (
                <Field label="Button label" name="ctaLabel" error={fieldErrors.ctaLabel}>
                  <TextInput value={content.ctaLabel} maxLength={LIMITS.ctaLabel} disabled={!canManage} onFocus={() => setFocus('ctaLabel')} onChange={(ev) => set('ctaLabel', ev.target.value)} />
                </Field>
              ) : null}
            </div>
          </Panel>
          <Panel title="Variables" description="Select a field, then insert a variable.">
            <ul className="stack" aria-label="Allowed variables">
              {detail.variables.map((v) => (
                <li key={v.name} className="between">
                  <span>
                    <code>{v.token}</code> <small className="muted">{v.sample ?? 'No sample'}</small>
                  </span>
                  {canManage ? (
                    <Button variant="link" icon={Plus} onClick={() => insert(v.token)} aria-label={`Insert ${v.token}`}>
                      Insert
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
        <div className="stack">
          <Panel title="Preview" description="Rendered with sample values.">
            {!result ? (
              <Skeleton height={160} />
            ) : (
              <div className="stack" aria-label="Template preview">
                {problems.length ? (
                  <Alert tone="r" title="Fix these before saving">
                    <ul>
                      {problems.map((p, i) => (
                        <li key={`${p.field}-${i}`}>{p.message}</li>
                      ))}
                    </ul>
                  </Alert>
                ) : null}
                <small className="muted">{result.eyebrow}</small>
                <b>{result.title}</b>
                <p>{result.body}</p>
                {result.ctaLabel ? (
                  <div>
                    <Pill tone="b">{result.ctaLabel}</Pill>
                  </div>
                ) : null}
                {result.smsText ? (
                  <KeyValueList>
                    <KeyValue label="SMS" value={result.smsText} />
                  </KeyValueList>
                ) : null}
                {result.pushText ? (
                  <KeyValueList>
                    <KeyValue label="App notification" value={result.pushText} />
                  </KeyValueList>
                ) : null}
              </div>
            )}
          </Panel>
          <Panel title="Details">
            <KeyValueList>
              <KeyValue label="Sent as" value={result?.channelsLabel ?? '—'} />
              <KeyValue label="Used by" value={detail.usedBy.join(', ') || 'No delivery rule'} />
              <KeyValue label="Personal data" value={detail.usesPersonalData ? 'Yes' : 'No'} />
              <KeyValue label="Signing link" value={detail.allowsSigningLink ? 'Allowed' : 'Not allowed'} />
              <KeyValue label="Version" value={version ? `v${version.versionNo} • ${version.status === 'draft' ? `edited ${formatDateTime(version.updatedAt, timeZone)}` : `published ${formatDateTime(version.publishedAt, timeZone)}`}` : '—'} />
              {detail.published?.changeNote ? <KeyValue label="Last change" value={detail.published.changeNote} /> : null}
            </KeyValueList>
          </Panel>
        </div>
      </div>
      <ConfirmDialog
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        title={`Publish v${detail.draft?.versionNo ?? ''}?`}
        description="New messages use this wording straight away. Messages already queued keep the version they were created with."
        confirmLabel="Publish"
        confirmIcon={Upload}
        requireReason
        reasonLabel="Change note"
        reasonMinLength={3}
        pending={publish.isPending}
        onConfirm={async (reason) => {
          try {
            await publish.mutateAsync({ changeNote: reason!, rowVersion: detail.draft!.rowVersion });
            toast.success(`${detail.name} published`);
          } catch (error) {
            handleError(error);
            throw error;
          }
        }}
      />
      <ConfirmDialog
        open={discardOpen}
        onClose={() => setDiscardOpen(false)}
        title="Discard this draft?"
        description="The published version stays in use. The draft cannot be recovered."
        confirmLabel="Discard draft"
        confirmIcon={Trash2}
        tone="danger"
        pending={discardDraft.isPending}
        onConfirm={async () => {
          await discardDraft.mutateAsync(detail.draft!.rowVersion);
          toast.success('Draft discarded');
        }}
      />
    </>
  );
}

/** S17-A Edit notification template (`/communications/templates/:templateKey`). */
export default function TemplatePage() {
  const { templateKey = '' } = useParams();
  const template = useTemplate(templateKey);
  const content = useMemo(() => template.data, [template.data]);
  return (
    <Page>
      {template.isError ? (
        errorStatus(template.error) === 404 ? (
          <NotFoundState backTo="/communications" backLabel="Back to Email & SMS" />
        ) : (
          <ErrorState error={template.error} thing="the template" onRetry={() => void template.refetch()} />
        )
      ) : !content ? (
        <Skeleton height={420} />
      ) : (
        <Editor detail={content} onReload={() => void template.refetch()} />
      )}
    </Page>
  );
}
