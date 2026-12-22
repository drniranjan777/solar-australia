/** UI-08 Checklist templates (`/checklist-templates?status=`): register of versioned global checklists. */
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Eye, Info, ListChecks, Plus } from 'lucide-react';
import { useCan } from '@solara/api-client/react';
import { Alert, Button, ButtonLink, EmptyState, ErrorState, Page, PageHeading, Panel, Table, Tabs, formatDate, formatLongDate, type TableColumn } from '@solara/ui';
import { useTemplateVersions, type TemplateVersionSummary, type VersionStatusFilter } from '../api';
import { NewDraftDialog, VersionStatusPill } from '../components';
import { TEMPLATE_MANAGE } from '../vocabulary';

const FILTERS: VersionStatusFilter[] = ['all', 'published', 'drafts', 'archived'];
const FILTER_LABELS: Record<VersionStatusFilter, string> = { all: 'All versions', published: 'Published', drafts: 'Drafts', archived: 'Archived' };

export default function ChecklistTemplatesPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const raw = params.get('status') as VersionStatusFilter | null;
  const status: VersionStatusFilter = raw && FILTERS.includes(raw) ? raw : 'all';
  const versions = useTemplateVersions(status);
  const canManage = useCan(TEMPLATE_MANAGE);
  const [creating, setCreating] = useState(false);
  const counts = versions.data?.counts;
  const rows = versions.data?.items ?? [];
  const newestDraft = rows.filter((v) => v.status === 'draft' || v.status === 'in_review').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];

  const columns: TableColumn<TemplateVersionSummary>[] = [
    {
      id: 'template',
      header: 'Template',
      cell: (v) => (
        <span>
          <b>{v.templateName}</b>
          <br />
          <small className="muted">{v.jobTypeLabel}</small>
        </span>
      ),
    },
    { id: 'items', header: 'Items', cell: (v) => v.itemCount, align: 'right' },
    { id: 'stages', header: 'Stages', cell: (v) => v.stageCount, align: 'right' },
    { id: 'version', header: 'Version', cell: (v) => `v${v.versionNo}` },
    { id: 'effective', header: 'Effective from', cell: (v) => (v.effectiveFrom ? formatLongDate(v.effectiveFrom) : '—') },
    { id: 'updated', header: 'Last change', cell: (v) => formatDate(v.updatedAt) },
    { id: 'status', header: 'Status', cell: (v) => <VersionStatusPill status={v.status} /> },
  ];

  return (
    <Page>
      <PageHeading
        title="Checklist templates"
        description="Versioned checklists published to every company. Jobs keep the version they started with."
        actions={
          canManage ? (
            <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>
              New draft version
            </Button>
          ) : null
        }
      />
      <Tabs
        label="Version status"
        value={status}
        onChange={(id) => {
          const next = new URLSearchParams(params);
          if (id === 'all') next.delete('status');
          else next.set('status', id);
          setParams(next, { replace: true });
        }}
        items={FILTERS.map((f) => ({ id: f, label: FILTER_LABELS[f], count: counts?.[f] }))}
      />
      <Panel
        title="Template versions"
        actions={
          newestDraft ? (
            <ButtonLink variant="link" icon={Eye} to={`/tasks/${newestDraft.id}/preview`}>
              Preview checklist
            </ButtonLink>
          ) : null
        }
      >
        {versions.isError ? (
          <ErrorState error={versions.error} thing="checklist versions" onRetry={() => versions.refetch()} />
        ) : (
          <Table
            caption="Checklist template versions"
            columns={columns}
            rows={rows}
            getRowId={(v) => v.id}
            getRowHref={(v) => `/checklist-templates/${v.templateId}?version=${v.id}`}
            loading={versions.isLoading}
            empty={<EmptyState compact icon={ListChecks} title="No checklist versions yet." />}
          />
        )}
      </Panel>
      <Alert tone="b" icon={Info} title="Version control">
        Publication affects new jobs only. Existing evidence stays on its original checklist.
      </Alert>
      {creating ? (
        <NewDraftDialog
          open
          onClose={() => setCreating(false)}
          onCreated={(draft) => {
            setCreating(false);
            navigate(`/checklist-templates/${draft.templateId}?version=${draft.id}`);
          }}
        />
      ) : null}
    </Page>
  );
}
