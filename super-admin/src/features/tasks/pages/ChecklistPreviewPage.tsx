/**
 * S13 Preview checklist (`/tasks/:templateId/preview?panels=&inverters=&modules=&installers=`): generated
 * requirements for a sample job, validation, readiness approvals and publication.
 */
import { useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { AlertCircle, ArrowLeft, Check, CircleCheck, Minus, CircleDot, Pencil, Plus, Send, SlidersHorizontal } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  ErrorState,
  Field,
  Item,
  KeyValue,
  KeyValueList,
  Mark,
  Modal,
  NotFoundState,
  NumberInput,
  Page,
  PageHeading,
  Panel,
  Pill,
  Select,
  SkeletonText,
  Textarea,
  formatLongDate,
  toWords,
  useToast,
} from '@solara/ui';
import {
  useApprovers,
  useChecklistPreview,
  useChecklistTemplate,
  useCreateDraft,
  useSubmitVersion,
  useTemplateVersion,
  type PreviewSampleView,
  type TemplateVersionDetail,
} from '../api';
import { errorMessage, fieldError, ProblemList, PublishDialog, ReadinessReferences, VersionStatusPill } from '../components';
import { TEMPLATE_MANAGE, TEMPLATE_PUBLISH, previewIcon } from '../vocabulary';

const LIMITS = {
  panels: { min: 1, max: 200, label: 'Panels' },
  inverters: { min: 1, max: 10, label: 'Inverters' },
  batteryModules: { min: 0, max: 50, label: 'Battery modules' },
  installers: { min: 1, max: 5, label: 'Installers' },
} as const;

type SampleKey = keyof typeof LIMITS;
const QUERY_KEYS: Record<SampleKey, string> = { panels: 'panels', inverters: 'inverters', batteryModules: 'modules', installers: 'installers' };

function plural(n: number, one: string, many: string) {
  return n === 0 ? `no ${many}` : `${toWords(n)} ${n === 1 ? one : many}`;
}

export function sampleSentence(sample: PreviewSampleView, battery: boolean): string {
  const parts = [`${sample.panels} panels`, plural(sample.inverters, 'inverter', 'inverters')];
  if (battery) parts.push(plural(sample.batteryModules, 'battery module', 'battery modules'));
  return parts.length === 3 ? `${parts[0]}, ${parts[1]} and ${parts[2]}` : parts.join(' and ');
}

export default function ChecklistPreviewPage() {
  const { templateId = '' } = useParams();
  const version = useTemplateVersion(templateId);
  if (version.isLoading) {
    return (
      <Page>
        <PageHeading title="Preview checklist" />
        <Panel>
          <SkeletonText lines={8} />
        </Panel>
      </Page>
    );
  }
  if (isApiError(version.error) && version.error.status === 404) {
    return (
      <Page>
        <NotFoundState backTo="/tasks" backLabel="Back to task library" />
      </Page>
    );
  }
  if (version.isError || !version.data) {
    return (
      <Page>
        <PageHeading title="Preview checklist" />
        <ErrorState error={version.error} thing="this checklist" onRetry={() => version.refetch()} />
      </Page>
    );
  }
  return <Preview version={version.data} />;
}

function Preview({ version }: { version: TemplateVersionDetail }) {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const me = useMe();
  const [params, setParams] = useSearchParams();
  const canManage = useCan(TEMPLATE_MANAGE);
  const canPublish = useCan(TEMPLATE_PUBLISH);
  const battery = version.jobType === 'PVB';
  const template = useChecklistTemplate(version.templateId);
  const createDraft = useCreateDraft();
  const [changingSample, setChangingSample] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [requesting, setRequesting] = useState(false);

  const sample = useMemo(() => {
    const out: Partial<PreviewSampleView> = {};
    (Object.keys(QUERY_KEYS) as SampleKey[]).forEach((k) => {
      const raw = params.get(QUERY_KEYS[k]);
      const n = raw === null ? NaN : Number(raw);
      if (Number.isInteger(n) && n >= LIMITS[k].min && n <= LIMITS[k].max) out[k] = n;
    });
    return out;
  }, [params]);
  const preview = useChecklistPreview(version.id, sample);
  const effective = preview.data?.sample ?? { ...version.previewDefaults, ...sample };

  const isAuthor = !!me.user && version.authorId === me.user.id;
  const isSubmitter = version.status === 'in_review' && version.submittedById === me.user?.id;
  const nominatedElsewhere = version.status === 'in_review' && !!version.approverId && version.approverId !== me.user?.id;
  const validation = preview.data?.validation ?? version.validation;
  const missingReadiness = version.readinessRequirements.filter((r) => !r.satisfied);
  const publishable = version.status === 'draft' || version.status === 'in_review';
  const publishBlocked = !validation.passed || missingReadiness.length > 0 || !!version.scheduledConflict;
  const selfBlocked = isAuthor || isSubmitter;
  const latest = template.data?.versions[0];
  const isLatestPublished = version.status === 'published' && latest?.id === version.id;
  const previousPublished = template.data?.versions.find((v) => v.status === 'published' && v.id !== version.id) ?? null;
  const fromDefinitionId = (location.state as { fromDefinitionId?: string } | null)?.fromDefinitionId;
  const editTarget =
    fromDefinitionId ?? validation.problems.find((p) => p.definitionId)?.definitionId ?? version.definitions[0]?.id ?? null;

  const startDraft = async () => {
    try {
      const draft = await createDraft.mutateAsync({ templateId: version.templateId, fromVersionId: version.id });
      navigate(`/tasks/${draft.id}/preview`);
    } catch (e) {
      const existing = isApiError(e) && e.code === 'DRAFT_EXISTS' ? (e.details as { versionId?: string } | undefined)?.versionId : undefined;
      if (existing) navigate(`/tasks/${existing}/preview`);
      else toast.error(errorMessage(e));
    }
  };

  return (
    <Page>
      <PageHeading
        title="Preview checklist"
        description={`${version.templateName} / v${version.versionNo} ${version.statusLabel.toLowerCase()} / ${sampleSentence(effective as PreviewSampleView, battery)}`}
        meta={<VersionStatusPill status={version.status} />}
        back={{ to: '/tasks', label: 'Back to task library' }}
        actions={
          <Button variant="link" icon={SlidersHorizontal} onClick={() => setChangingSample(true)}>
            Change sample
          </Button>
        }
      />

      <div className="grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.6fr) minmax(0, 1fr)', gap: 21, alignItems: 'start' }}>
        <Panel title="Generated requirements" description={preview.data ? `${preview.data.itemCount} tasks across ${preview.data.stageCount} capture stages` : undefined}>
          {preview.isLoading ? (
            <SkeletonText lines={8} />
          ) : preview.isError ? (
            <ErrorState error={preview.error} thing="the generated requirements" onRetry={() => preview.refetch()} />
          ) : (
            <div className="stack-sm">
              {preview.data!.requirements.map((r) => (
                <Item
                  key={r.definitionIds.join('|')}
                  leading={<Mark icon={previewIcon(r.icon)} tone="b" />}
                  title={r.label}
                  description={r.applicable ? r.roleLabel : `${r.roleLabel} • ${r.reason ?? 'Not required for this sample'}`}
                  to={`/tasks/${version.id}/definitions/${r.definitionIds[0]}`}
                  trailing={
                    r.applicable && r.quantity > 0 ? (
                      <Pill tone="b" icon={CircleDot}>{`${r.quantity} ${r.noun}`}</Pill>
                    ) : (
                      <Pill tone="n" icon={Minus}>
                        Not required
                      </Pill>
                    )
                  }
                />
              ))}
              {!preview.data!.requirements.length ? <small className="muted">This version has no tasks yet.</small> : null}
            </div>
          )}
        </Panel>

        <div className="stack">
          <Panel title="Publication">
            <KeyValueList>
              <KeyValue label="Scope" value="All companies" />
              <KeyValue label="Start date" value={version.effectiveFrom ? formatLongDate(version.effectiveFrom) : 'Chosen when published'} />
              <KeyValue label="Open jobs" value="Unchanged" />
              <KeyValue
                label="Dependencies"
                value={validation.passed ? 'Passed' : <span className="text-r">{`${validation.problems.length} problem${validation.problems.length === 1 ? '' : 's'}`}</span>}
              />
              <KeyValue label="Author" value={version.authorName ?? '—'} />
              <KeyValue label="Approver" value={version.approverName ?? '—'} />
            </KeyValueList>
          </Panel>

          {validation.passed ? (
            <Alert tone="g" icon={CircleCheck} title="Checklist validated">
              All required roles, dependencies and quantities are defined.
            </Alert>
          ) : (
            <Alert tone="r" icon={AlertCircle} title="Checklist can't be published">
              <ProblemList problems={validation.problems} versionId={version.id} />
            </Alert>
          )}

          <Panel title="Release readiness" description="Approvals from the release readiness register">
            <ReadinessReferences items={version.readiness} requirements={version.readinessRequirements} />
          </Panel>

          {version.scheduledConflict && publishable ? <Alert tone="y" title={version.scheduledConflict} /> : null}

          {publishable ? (
            <div className="stack-sm">
              {canPublish ? (
                <Button
                  variant="primary"
                  icon={Check}
                  block
                  disabled={publishBlocked || selfBlocked || nominatedElsewhere}
                  onClick={() => setPublishing(true)}
                >
                  Publish version {version.versionNo}
                </Button>
              ) : null}
              {selfBlocked ? (
                <small className="muted">
                  {isAuthor ? 'You authored this draft. Another Super Admin must publish it.' : 'You submitted this version. Another Super Admin must publish it.'}
                </small>
              ) : null}
              {nominatedElsewhere ? <small className="muted">{`Waiting for ${version.approverName ?? 'the nominated approver'} to decide.`}</small> : null}
              {missingReadiness.length ? <small className="muted">Record the readiness approval before publishing.</small> : null}
              {canManage && version.status === 'draft' ? (
                <Button variant="link" icon={Send} disabled={!validation.passed} onClick={() => setRequesting(true)}>
                  Request approval
                </Button>
              ) : null}
              {editTarget ? (
                <ButtonLink icon={Pencil} to={`/tasks/${version.id}/definitions/${editTarget}`}>
                  Edit task
                </ButtonLink>
              ) : canManage && version.status === 'draft' ? (
                <ButtonLink icon={Plus} to={`/tasks/${version.id}/definitions/new`}>
                  Add a task
                </ButtonLink>
              ) : null}
            </div>
          ) : isLatestPublished && canManage ? (
            <Button variant="primary" icon={Plus} pending={createDraft.isPending} onClick={startDraft}>
              Create draft v{version.versionNo + 1}
            </Button>
          ) : (
            <ButtonLink icon={ArrowLeft} to="/tasks">
              Back to library
            </ButtonLink>
          )}
        </div>
      </div>

      {changingSample ? (
        <SampleDialog
          sample={effective as PreviewSampleView}
          battery={battery}
          onClose={() => setChangingSample(false)}
          onApply={(next) => {
            const q = new URLSearchParams(params);
            (Object.keys(QUERY_KEYS) as SampleKey[]).forEach((k) => {
              if (k === 'batteryModules' && !battery) return;
              q.set(QUERY_KEYS[k], String(next[k]));
            });
            setParams(q, { replace: true });
            setChangingSample(false);
          }}
        />
      ) : null}

      {publishing ? (
        <PublishDialog
          open
          version={version}
          previousPublishedNo={previousPublished?.versionNo ?? null}
          onClose={() => setPublishing(false)}
          onPublished={() => {
            setPublishing(false);
            navigate('/tasks');
          }}
        />
      ) : null}

      {requesting ? <RequestApprovalDialog version={version} onClose={() => setRequesting(false)} /> : null}
    </Page>
  );
}

function SampleDialog({
  sample,
  battery,
  onClose,
  onApply,
}: {
  sample: PreviewSampleView;
  battery: boolean;
  onClose: () => void;
  onApply: (sample: PreviewSampleView) => void;
}) {
  const [values, setValues] = useState<Record<SampleKey, number | null>>({ ...sample });
  const [touched, setTouched] = useState(false);
  const keys = (Object.keys(LIMITS) as SampleKey[]).filter((k) => battery || k !== 'batteryModules');
  const errorFor = (k: SampleKey) => {
    const v = values[k];
    const { min, max } = LIMITS[k];
    return v === null || !Number.isInteger(v) || v < min || v > max ? `Enter a whole number from ${min} to ${max}.` : undefined;
  };
  const valid = keys.every((k) => !errorFor(k));
  return (
    <Modal
      open
      onClose={onClose}
      title="Change sample"
      description="Preview the checklist with realistic quantities."
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            onClick={() => {
              setTouched(true);
              if (valid) onApply({ ...sample, ...(values as PreviewSampleView), batteryModules: battery ? (values.batteryModules ?? 0) : 0 });
            }}
          >
            Update preview
          </Button>
        </>
      }
    >
      <div className="grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 16 }}>
        {keys.map((k) => (
          <Field key={k} label={LIMITS[k].label} name={k} required error={touched ? errorFor(k) : undefined}>
            <NumberInput integer value={values[k]} onChange={(v) => setValues((s) => ({ ...s, [k]: v }))} />
          </Field>
        ))}
      </div>
    </Modal>
  );
}

/** S13 "Request approval": submits the draft for review (the same submit as UI-08-A), notifying approvers. */
export function RequestApprovalDialog({ version, onClose }: { version: TemplateVersionDetail; onClose: () => void }) {
  const toast = useToast();
  const submit = useSubmitVersion();
  const approvers = useApprovers(version.id);
  const [changeNote, setChangeNote] = useState(version.changeNote ?? '');
  const [approverId, setApproverId] = useState('');
  const [touched, setTouched] = useState(false);
  const noteError = touched && changeNote.trim().length < 3 ? 'Enter a change note of at least 3 characters.' : fieldError(submit.error, 'changeNote');
  return (
    <Modal
      open
      onClose={onClose}
      busy={submit.isPending}
      title={`Request approval for v${version.versionNo}`}
      description="Another Super Admin approves and publishes the checklist."
      footer={
        <>
          <Button onClick={onClose} disabled={submit.isPending}>
            Cancel
          </Button>
          <Button
            variant="primary"
            icon={Send}
            pending={submit.isPending}
            onClick={async () => {
              setTouched(true);
              if (changeNote.trim().length < 3) return;
              try {
                await submit.mutateAsync({ versionId: version.id, changeNote: changeNote.trim(), approverId: approverId || undefined });
                toast.success(`${version.templateName} v${version.versionNo} sent for approval.`);
                onClose();
              } catch {
                // shown below
              }
            }}
          >
            Request approval
          </Button>
        </>
      }
    >
      <div className="stack">
        <Field label="Change note" name="changeNote" required error={noteError}>
          <Textarea value={changeNote} maxLength={500} showCount rows={3} onChange={(e) => setChangeNote(e.target.value)} />
        </Field>
        <Field label="Approver" name="approverId" optional hint="Leave blank to notify every Super Admin who can publish checklists." error={fieldError(submit.error, 'approverId')}>
          <Select
            value={approverId}
            onChange={(e) => setApproverId(e.target.value)}
            placeholder="Any approver"
            options={(approvers.data?.items ?? []).map((a) => ({ value: a.userId, label: `${a.name} • ${a.roleName}` }))}
          />
        </Field>
        {submit.error && !fieldError(submit.error, 'changeNote') && !fieldError(submit.error, 'approverId') ? (
          <Alert tone="r" title="Not sent for approval">
            {errorMessage(submit.error)}
          </Alert>
        ) : null}
      </div>
    </Modal>
  );
}
