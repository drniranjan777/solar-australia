/**
 * UI-08-A Checklist template versions (`/checklist-templates/:templateId?version=`): versions of one
 * template, the selected version's publication panel (submit, return, approve and publish, archive) and
 * the comparison with another version.
 */
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { AlertCircle, Archive, Check, CircleCheck, GitCompare, Plus, Send, Trash2, Undo2 } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import { isStepUpCancelled, useStepUp } from '@solara/web-auth';
import {
  Alert,
  Button,
  ConfirmDialog,
  ErrorState,
  Field,
  Item,
  KeyValue,
  KeyValueList,
  Mark,
  NotFoundState,
  Page,
  PageHeading,
  Panel,
  Select,
  SkeletonText,
  Table,
  Textarea,
  formatDateTime,
  formatLongDate,
  useToast,
  type TableColumn,
} from '@solara/ui';
import {
  useApprovers,
  useArchiveVersion,
  useChecklistTemplate,
  useDiscardDraft,
  useReturnVersion,
  useSubmitVersion,
  useTemplateVersion,
  useVersionDiff,
  useWithdrawVersion,
  type ChecklistTemplateDetail,
  type TemplateVersionDetail,
  type TemplateVersionSummary,
} from '../api';
import { DiffTable, errorMessage, fieldError, NewDraftDialog, ProblemList, PublishDialog, ReadinessReferences, VersionStatusPill } from '../components';
import { TEMPLATE_MANAGE, TEMPLATE_PUBLISH } from '../vocabulary';

export default function ChecklistTemplateVersionsPage() {
  const { templateId = '' } = useParams();
  const template = useChecklistTemplate(templateId);
  if (template.isLoading) {
    return (
      <Page>
        <PageHeading title="Checklist template" />
        <Panel>
          <SkeletonText lines={6} />
        </Panel>
      </Page>
    );
  }
  if (isApiError(template.error) && template.error.status === 404) {
    return (
      <Page>
        <NotFoundState backTo="/checklist-templates" backLabel="Back to checklist templates" />
      </Page>
    );
  }
  if (template.isError || !template.data) {
    return (
      <Page>
        <PageHeading title="Checklist template" />
        <ErrorState error={template.error} thing="this checklist template" onRetry={() => template.refetch()} />
      </Page>
    );
  }
  return <TemplateVersions template={template.data} />;
}

function TemplateVersions({ template }: { template: ChecklistTemplateDetail }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const canManage = useCan(TEMPLATE_MANAGE);
  const [creating, setCreating] = useState(false);
  const [comparing, setComparing] = useState(false);
  const selectedId = params.get('version') ?? template.currentPublishedVersionId ?? template.versions[0]?.id ?? null;
  const selected = useTemplateVersion(selectedId);
  const current = template.versions.find((v) => v.id === template.currentPublishedVersionId);
  const diff = useVersionDiff(selectedId, selected.data?.compareVersionId ?? null, comparing && !!selected.data?.compareVersionId);

  const select = (id: string) => {
    const next = new URLSearchParams(params);
    next.set('version', id);
    setParams(next, { replace: true });
    setComparing(false);
  };

  const columns: TableColumn<TemplateVersionSummary>[] = [
    { id: 'version', header: 'Version', cell: (v) => <b>{`v${v.versionNo}`}</b> },
    { id: 'status', header: 'Status', cell: (v) => <VersionStatusPill status={v.status} /> },
    { id: 'effective', header: 'Effective from', cell: (v) => (v.effectiveFrom ? formatLongDate(v.effectiveFrom) : '—') },
    { id: 'items', header: 'Items', cell: (v) => v.itemCount, align: 'right' },
    { id: 'author', header: 'Author', cell: (v) => v.authorName ?? 'Reference data' },
    { id: 'approver', header: 'Approver', cell: (v) => v.approverName ?? '—' },
    { id: 'note', header: 'Change note', cell: (v) => <span title={v.changeNote ?? undefined}>{v.changeNote ? (v.changeNote.length > 48 ? `${v.changeNote.slice(0, 47)}…` : v.changeNote) : '—'}</span> },
    {
      id: 'actions',
      header: 'Actions',
      hideHeader: true,
      align: 'right',
      cell: (v) => (
        <span style={{ display: 'flex', gap: 12, justifyContent: 'flex-end' }} onClick={(e) => e.stopPropagation()}>
          <Link to={`/tasks/${v.id}/preview`}>Preview</Link>
          <Link to={`/tasks?version=${v.id}`}>Tasks</Link>
        </span>
      ),
    },
  ];

  return (
    <Page>
      <PageHeading
        title={template.name}
        back={{ to: '/checklist-templates', label: 'Back to checklist templates' }}
        description={`${template.jobTypeLabel} / ${current ? `Published v${current.versionNo}` : 'Not published'} / Shared across all companies`}
        actions={
          canManage && !template.openVersionId ? (
            <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>
              New draft version
            </Button>
          ) : null
        }
      />
      <div className="grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.55fr) minmax(0, 1fr)', gap: 21, alignItems: 'start' }}>
        <Panel title="Versions">
          <Table
            caption={`${template.name} versions`}
            columns={columns}
            rows={template.versions}
            getRowId={(v) => v.id}
            onRowClick={(v) => select(v.id)}
            rowClassName={(v) => (v.id === selectedId ? 'picked' : undefined)}
          />
        </Panel>
        <div className="stack">
          {selected.isLoading ? (
            <Panel title="Publication">
              <SkeletonText lines={6} />
            </Panel>
          ) : selected.isError || !selected.data ? (
            <ErrorState error={selected.error} thing="this version" onRetry={() => selected.refetch()} />
          ) : (
            <PublicationPanel
              key={`${selected.data.id}-${selected.data.rowVersion}`}
              version={selected.data}
              template={template}
              comparing={comparing}
              onCompare={() => setComparing((c) => !c)}
              onDiscarded={() => {
                const next = new URLSearchParams(params);
                next.delete('version');
                setParams(next, { replace: true });
              }}
            />
          )}
        </div>
      </div>

      {comparing && selected.data?.compareVersionId ? (
        <Panel title={`Changes from v${selected.data.compareVersionNo}`}>
          {diff.isError ? (
            <ErrorState error={diff.error} thing="the differences" onRetry={() => diff.refetch()} />
          ) : (
            <DiffTable caption={`Changes in v${selected.data.versionNo} from v${selected.data.compareVersionNo}`} entries={diff.data?.entries ?? []} loading={diff.isLoading} />
          )}
        </Panel>
      ) : null}

      {creating ? (
        <NewDraftDialog
          open
          templateIds={[template.id]}
          onClose={() => setCreating(false)}
          onCreated={(draft) => {
            setCreating(false);
            navigate(`/checklist-templates/${template.id}?version=${draft.id}`);
          }}
        />
      ) : null}
    </Page>
  );
}

function PublicationPanel({
  version,
  template,
  comparing,
  onCompare,
  onDiscarded,
}: {
  version: TemplateVersionDetail;
  template: ChecklistTemplateDetail;
  comparing: boolean;
  onCompare: () => void;
  onDiscarded: () => void;
}) {
  const me = useMe();
  const toast = useToast();
  const stepUp = useStepUp();
  const canManage = useCan(TEMPLATE_MANAGE);
  const canPublish = useCan(TEMPLATE_PUBLISH);
  const submit = useSubmitVersion();
  const withdraw = useWithdrawVersion();
  const returnVersion = useReturnVersion();
  const archive = useArchiveVersion();
  const discard = useDiscardDraft();
  const approvers = useApprovers(version.id, canManage && version.status === 'draft');
  const [changeNote, setChangeNote] = useState(version.changeNote ?? '');
  const [approverId, setApproverId] = useState('');
  const [touched, setTouched] = useState(false);
  const [dialog, setDialog] = useState<'return' | 'archive' | 'publish' | 'discard' | null>(null);

  const userId = me.user?.id;
  const isAuthor = !!userId && version.authorId === userId;
  const isSubmitter = !!userId && version.submittedById === userId;
  const nominee = version.status === 'in_review' ? version.approverId : null;
  const canDecide = canPublish && version.status === 'in_review' && !isAuthor && !isSubmitter && (!nominee || nominee === userId);
  const previousPublished = template.versions.find((v) => v.status === 'published' && v.id !== version.id);
  const noteError = touched && changeNote.trim().length < 3 ? 'Enter a change note of at least 3 characters.' : fieldError(submit.error, 'changeNote');

  const doSubmit = async () => {
    setTouched(true);
    if (changeNote.trim().length < 3) return;
    try {
      await submit.mutateAsync({ versionId: version.id, changeNote: changeNote.trim(), approverId: approverId || undefined });
      toast.success(`v${version.versionNo} sent for approval.`);
    } catch {
      // shown below
    }
  };

  return (
    <>
      <Panel title="Publication" description={`v${version.versionNo} • ${version.statusLabel}`}>
        <KeyValueList>
          <KeyValue label="Scope" value="All companies" />
          <KeyValue label="Effective from" value={version.effectiveFrom ? formatLongDate(version.effectiveFrom) : '—'} />
          <KeyValue label="Open jobs" value="Unchanged" />
          <KeyValue label="Jobs on this version" value={String(version.jobCount)} />
          <KeyValue label="Dependencies" value={version.validation.passed ? 'Passed' : `${version.validation.problems.length} problems`} />
          <KeyValue label="Author" value={version.authorName ?? 'Reference data'} />
          <KeyValue label="Approver" value={version.approverName ?? '—'} />
          {version.submittedAt ? <KeyValue label="Submitted" value={`${formatDateTime(version.submittedAt)}${version.submittedByName ? ` by ${version.submittedByName}` : ''}`} /> : null}
          {version.archiveReason ? <KeyValue label="Archive reason" value={version.archiveReason} /> : null}
        </KeyValueList>

        <div className="stack" style={{ marginTop: 16 }}>
          {version.status === 'draft' && canManage ? (
            <>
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
              <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between' }}>
                {!version.decisions.length ? (
                  <Button variant="danger" icon={Trash2} onClick={() => setDialog('discard')}>
                    Discard draft
                  </Button>
                ) : (
                  <span />
                )}
                <Button variant="primary" icon={Send} pending={submit.isPending} disabled={!version.validation.passed} onClick={doSubmit}>
                  Submit for approval
                </Button>
              </div>
            </>
          ) : null}

          {version.status === 'in_review' ? (
            canDecide ? (
              <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between' }}>
                <Button variant="danger" icon={Undo2} onClick={() => setDialog('return')}>
                  Return to draft
                </Button>
                <Button
                  variant="primary"
                  icon={Check}
                  disabled={!version.validation.passed || version.readinessRequirements.some((r) => !r.satisfied) || !!version.scheduledConflict}
                  onClick={() => setDialog('publish')}
                >
                  Approve and publish
                </Button>
              </div>
            ) : (
              <div className="stack-sm">
                <small className="muted">
                  {isAuthor || isSubmitter
                    ? 'You authored or submitted this version. Another Super Admin must approve it.'
                    : nominee && nominee !== userId
                      ? `Waiting for ${version.approverName ?? 'the nominated approver'} to decide.`
                      : 'Waiting for an approver.'}
                </small>
                {(isAuthor || isSubmitter) && canManage ? (
                  <Button
                    icon={Undo2}
                    pending={withdraw.isPending}
                    onClick={async () => {
                      try {
                        await withdraw.mutateAsync(version.id);
                        toast.success(`v${version.versionNo} withdrawn to draft.`);
                      } catch (e) {
                        toast.error(errorMessage(e));
                      }
                    }}
                  >
                    Withdraw to draft
                  </Button>
                ) : null}
              </div>
            )
          ) : null}

          {(version.status === 'scheduled' || version.status === 'superseded') && canPublish ? (
            <Button icon={Archive} onClick={() => setDialog('archive')}>
              Archive version
            </Button>
          ) : null}

          {version.compareVersionId ? (
            <Button variant="link" icon={GitCompare} aria-pressed={comparing} onClick={onCompare}>
              {comparing ? `Hide comparison with v${version.compareVersionNo}` : `Compare with v${version.compareVersionNo}`}
            </Button>
          ) : null}
        </div>
      </Panel>

      {version.scheduledConflict && (version.status === 'draft' || version.status === 'in_review') ? <Alert tone="y" title={version.scheduledConflict} /> : null}

      {!version.validation.passed ? (
        <Alert tone="r" icon={AlertCircle} title="Checklist has problems" actions={<Link to={`/tasks?version=${version.id}`}>Open task library</Link>}>
          <p style={{ margin: 0 }}>{`${version.validation.problems.length} task definition problems: cycles, impossible counts or missing roles.`}</p>
          <ProblemList problems={version.validation.problems} versionId={version.id} />
        </Alert>
      ) : null}

      <Panel title="Release readiness">
        <ReadinessReferences items={version.readiness} requirements={version.readinessRequirements} />
      </Panel>

      {version.decisions.length ? (
        <Panel title="Review history">
          <div className="stack-sm">
            {version.decisions.map((d) => (
              <Item
                key={`${d.submissionNo}-${d.decidedAt}`}
                leading={<Mark icon={d.decision === 'approved' ? CircleCheck : Undo2} tone={d.decision === 'approved' ? 'g' : 'y'} />}
                title={`${d.decision === 'approved' ? 'Approved' : 'Returned to draft'} by ${d.reviewerName}`}
                description={[formatDateTime(d.decidedAt), d.comment].filter(Boolean).join(' • ')}
              />
            ))}
          </div>
        </Panel>
      ) : null}

      {dialog === 'publish' ? (
        <PublishDialog open version={version} previousPublishedNo={previousPublished?.versionNo ?? null} onClose={() => setDialog(null)} onPublished={() => setDialog(null)} />
      ) : null}

      <ConfirmDialog
        open={dialog === 'return'}
        onClose={() => setDialog(null)}
        title={`Return v${version.versionNo} to draft?`}
        description="The author can change the draft and submit it again."
        confirmLabel="Return to draft"
        confirmIcon={Undo2}
        tone="danger"
        requireReason
        reasonLabel="Reason"
        reasonMinLength={3}
        pending={returnVersion.isPending}
        onConfirm={async (reason) => {
          await returnVersion.mutateAsync({ versionId: version.id, reason: reason ?? '' });
          toast.success(`v${version.versionNo} returned to draft.`);
        }}
      />

      <ConfirmDialog
        open={dialog === 'archive'}
        onClose={() => setDialog(null)}
        title={`Archive v${version.versionNo}?`}
        description="Archived versions are kept. Jobs that use this version keep it."
        confirmLabel="Archive version"
        confirmIcon={Archive}
        requireReason
        reasonLabel="Reason"
        reasonMinLength={3}
        pending={archive.isPending}
        onConfirm={async (reason) => {
          try {
            await stepUp(() => archive.mutateAsync({ versionId: version.id, reason: reason ?? '' }));
            toast.success(`v${version.versionNo} archived.`);
          } catch (e) {
            if (isStepUpCancelled(e)) return;
            throw e;
          }
        }}
      />

      <ConfirmDialog
        open={dialog === 'discard'}
        onClose={() => setDialog(null)}
        title={`Discard draft v${version.versionNo}?`}
        description="The draft and its task changes are deleted. Published versions are not affected."
        confirmLabel="Discard draft"
        confirmIcon={Trash2}
        tone="danger"
        pending={discard.isPending}
        onConfirm={async () => {
          await discard.mutateAsync(version.id);
          toast.success(`Draft v${version.versionNo} discarded.`);
          onDiscarded();
        }}
      />
    </>
  );
}
