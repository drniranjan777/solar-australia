/** S11 Task library (`/tasks?stage=&version=`): checklist template versions and task definitions. */
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ArrowRight, Eye, ListChecks, ListFilter, Plus } from 'lucide-react';
import { useCan } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  FilterSelect,
  Modal,
  Page,
  PageHeading,
  Panel,
  RadioGroup,
  Table,
  formatDate,
  type TableColumn,
} from '@solara/ui';
import { useChecklistTemplates, useTaskDefinitions, type TaskDefinitionRow, type TemplateVersionDetail, type TemplateVersionSummary } from '../api';
import { NewDraftDialog, VersionStatusPill } from '../components';
import { STAGE_OPTIONS, TEMPLATE_MANAGE } from '../vocabulary';

const STAGE_FILTERS = [{ value: '', label: 'All stages' }, ...STAGE_OPTIONS];

type Pending = { kind: 'choose-draft'; drafts: TemplateVersionSummary[] } | { kind: 'new-draft' } | { kind: 'edit-draft'; row: TaskDefinitionRow } | null;

export default function TaskLibraryPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const stage = params.get('stage') || null;
  const versionFilter = params.get('version') || null;
  const canManage = useCan(TEMPLATE_MANAGE);
  const templates = useChecklistTemplates();
  const definitions = useTaskDefinitions(stage, versionFilter);
  const [pending, setPending] = useState<Pending>(null);
  const [chosenDraft, setChosenDraft] = useState('');

  const versions = useMemo(
    () =>
      (templates.data?.items ?? [])
        .flatMap((t) => t.versions)
        .sort((a, b) => a.templateName.localeCompare(b.templateName) || b.versionNo - a.versionNo),
    [templates.data],
  );
  const drafts = versions.filter((v) => v.status === 'draft');
  const previewTarget = drafts[0] ?? versions.find((v) => v.status === 'published');
  const filteredVersion = versionFilter ? versions.find((v) => v.id === versionFilter) : undefined;

  const createTask = () => {
    if (drafts.length === 1) navigate(`/tasks/${drafts[0].id}/definitions/new`);
    else if (drafts.length > 1) {
      setChosenDraft(drafts[0].id);
      setPending({ kind: 'choose-draft', drafts });
    } else setPending({ kind: 'new-draft' });
  };

  const edit = (row: TaskDefinitionRow) => {
    const draft = row.drafts.find((d) => d.versionStatus === 'draft');
    if (draft) navigate(`/tasks/${draft.versionId}/definitions/${draft.definitionId}`);
    else if (!canManage || !row.published.length) navigate(`/tasks/${row.templateVersionId}/definitions/${row.definitionId}`);
    else setPending({ kind: 'edit-draft', row });
  };

  const openDraftCopy = (draft: TemplateVersionDetail, code: string) => {
    const copy = draft.definitions.find((d) => d.code === code);
    setPending(null);
    navigate(copy ? `/tasks/${draft.id}/definitions/${copy.id}` : `/tasks/${draft.id}/preview`);
  };

  const versionColumns: TableColumn<TemplateVersionSummary>[] = [
    { id: 'template', header: 'Template', cell: (v) => <b>{v.templateName}</b> },
    { id: 'jobType', header: 'Applies to', cell: (v) => v.jobType },
    { id: 'stages', header: 'Stages', cell: (v) => v.stageCount, align: 'right' },
    { id: 'version', header: 'Version', cell: (v) => `v${v.versionNo}` },
    { id: 'updated', header: 'Last change', cell: (v) => formatDate(v.updatedAt) },
    { id: 'status', header: 'Status', cell: (v) => <VersionStatusPill status={v.status} /> },
  ];

  const definitionColumns: TableColumn<TaskDefinitionRow>[] = [
    { id: 'code', header: 'Task code', cell: (r) => <b>{r.code}</b> },
    { id: 'label', header: 'Task name', cell: (r) => r.label },
    { id: 'stage', header: 'Stage', cell: (r) => r.stageLabel },
    {
      id: 'role',
      header: 'Assigned role',
      cell: (r) => <span title={r.roleLabels.join(', ')}>{r.primaryRoleLabel}{r.roleLabels.length > 1 ? ` +${r.roleLabels.length - 1}` : ''}</span>,
    },
    { id: 'quantity', header: 'Required quantity', cell: (r) => r.quantityLabel },
    {
      id: 'action',
      header: 'Action',
      hideHeader: true,
      align: 'right',
      cell: (r) => (
        <Button
          variant="link"
          onClick={(e) => {
            e.stopPropagation();
            edit(r);
          }}
        >
          {canManage ? 'Edit' : 'View'}
        </Button>
      ),
    },
  ];

  if (templates.isError) {
    return (
      <Page>
        <PageHeading title="Task library" />
        <ErrorState error={templates.error} thing="the task library" onRetry={() => templates.refetch()} />
      </Page>
    );
  }

  return (
    <Page>
      <PageHeading
        title="Task library"
        description="Publish standard tasks for all companies. Only Super Admin can edit this library."
        actions={
          canManage ? (
            <Button variant="primary" icon={Plus} onClick={createTask} disabled={templates.isLoading}>
              Create task
            </Button>
          ) : null
        }
      />

      <Panel
        title="Checklist templates"
        actions={
          previewTarget ? (
            <ButtonLink variant="link" icon={Eye} to={`/tasks/${previewTarget.id}/preview`}>
              Preview checklist
            </ButtonLink>
          ) : null
        }
      >
        <Table
          caption="Checklist template versions"
          columns={versionColumns}
          rows={versions}
          getRowId={(v) => v.id}
          getRowHref={(v) => `/tasks/${v.id}/preview`}
          loading={templates.isLoading}
          empty={
            <EmptyState
              icon={ListChecks}
              title="No checklist templates yet"
              actions={
                canManage ? (
                  <Button variant="primary" icon={Plus} onClick={() => setPending({ kind: 'new-draft' })}>
                    Create task
                  </Button>
                ) : null
              }
            />
          }
        />
      </Panel>

      <Panel
        title="Task definitions"
        actions={
          <FilterSelect
            label="Stage"
            icon={ListFilter}
            value={stage ?? ''}
            options={STAGE_FILTERS}
            onChange={(value) => {
              const next = new URLSearchParams(params);
              if (value) next.set('stage', value);
              else next.delete('stage');
              setParams(next, { replace: true });
            }}
          />
        }
      >
        {filteredVersion ? (
          <Alert
            tone="b"
            title={`Showing ${filteredVersion.templateName} v${filteredVersion.versionNo}`}
            actions={
              <Button
                variant="link"
                onClick={() => {
                  const next = new URLSearchParams(params);
                  next.delete('version');
                  setParams(next, { replace: true });
                }}
              >
                Show the latest tasks
              </Button>
            }
          />
        ) : null}
        <Table
          caption="Task definitions"
          columns={definitionColumns}
          rows={definitions.data?.items ?? []}
          getRowId={(r) => r.definitionId}
          onRowClick={(r) => edit(r)}
          loading={definitions.isLoading}
          error={definitions.isError ? <ErrorState error={definitions.error} thing="task definitions" onRetry={() => definitions.refetch()} /> : undefined}
          empty={<EmptyState compact icon={ListChecks} title={stage ? 'No tasks in this stage.' : 'No task definitions yet.'} />}
        />
      </Panel>

      <Modal
        open={pending?.kind === 'choose-draft'}
        onClose={() => setPending(null)}
        title="Add a task to which draft?"
        footer={
          <>
            <Button onClick={() => setPending(null)}>Cancel</Button>
            <Button variant="primary" icon={ArrowRight} onClick={() => chosenDraft && navigate(`/tasks/${chosenDraft}/definitions/new`)}>
              Continue
            </Button>
          </>
        }
      >
        <RadioGroup
          name="draft"
          label="Draft checklist"
          labelHidden
          value={chosenDraft}
          onValueChange={setChosenDraft}
          options={(pending?.kind === 'choose-draft' ? pending.drafts : []).map((d) => ({ value: d.id, label: `${d.templateName} • v${d.versionNo} draft` }))}
        />
      </Modal>

      {pending?.kind === 'new-draft' ? (
        <NewDraftDialog
          open
          title="Start a new draft"
          requireNote={false}
          onClose={() => setPending(null)}
          onCreated={(draft) => {
            setPending(null);
            navigate(`/tasks/${draft.id}/definitions/new`);
          }}
        />
      ) : null}

      {pending?.kind === 'edit-draft' ? (
        <NewDraftDialog
          open
          title={`Start a new draft to edit ${pending.row.code}`}
          requireNote={false}
          templateIds={pending.row.published.map((p) => p.templateId)}
          intro={<p className="muted">Published versions can't change. A new draft copies the published checklist so you can edit {pending.row.code}.</p>}
          onClose={() => setPending(null)}
          onCreated={(draft) => openDraftCopy(draft, pending.row.code)}
        />
      ) : null}
    </Page>
  );
}
