import { useParams } from 'react-router';
import { Bell, Users } from 'lucide-react';
import { useCan } from '@solara/api-client/react';
import { Alert, ButtonLink, EmptyState, ErrorState, formatDate, formatDateTime, Item, KeyValue, KeyValueList, Mark, Panel, Pill, SkeletonText, StatusPill, Table } from '@solara/ui';
import { useJob } from '../jobs/api';
import { useJobTeam } from './api';
import { HISTORY_LABELS, HISTORY_TONES } from './labels';

/** C10 Installation team (`/jobs/:jobId/team`): assigned people, installer records and assignment history. */
export default function TeamTab() {
  const { jobId = '' } = useParams();
  const team = useJobTeam(jobId);
  const job = useJob(jobId);
  const canAssign = useCan('jobs.assign');
  const canManageTeam = useCan(['team.read', 'team.manage'], { mode: 'any' });

  if (team.isPending) return <SkeletonText lines={10} />;
  if (team.isError) return <ErrorState error={team.error} thing="team" onRetry={() => void team.refetch()} />;
  const t = team.data;
  const tz = t.timezone;
  const isDraft = job.data?.status === 'draft';

  return (
    <div className="stack">
      {t.alerts.map((a) => (
        <Alert key={a} tone="r">
          {a}
        </Alert>
      ))}
      <Panel
        title="Assigned people"
        flush
        actions={
          <div className="row gap-2">
            {canManageTeam ? (
              <ButtonLink variant="link" icon={Users} to="/team">
                Manage team
              </ButtonLink>
            ) : null}
            {canAssign && !isDraft && t.assignments.length ? (
              <ButtonLink variant="link" icon={Users} to={`/jobs/${jobId}/edit/team`}>
                Reassign tasks
              </ButtonLink>
            ) : null}
          </div>
        }
      >
        <Table
          caption="Assigned people"
          rows={t.assignments}
          getRowId={(a) => `${a.memberId}-${a.jobRole}`}
          getRowHref={canManageTeam ? (a) => `/team/${a.memberId}` : undefined}
          empty={
            <div className="stack items-center gap-2 p-6 text-center">
              <span>No one is assigned yet.</span>
              {canAssign ? (
                <ButtonLink to={`/jobs/${jobId}/edit/team`} variant="primary">
                  Assign team
                </ButtonLink>
              ) : null}
            </div>
          }
          columns={[
            {
              id: 'member',
              header: 'Team member',
              cell: (a) => (
                <span className="row gap-2">
                  <b>{a.name}</b>
                  {a.isPrimary ? <Pill tone="n">Lead</Pill> : null}
                </span>
              ),
            },
            { id: 'role', header: 'Role', cell: (a) => a.jobRoleLabel },
            { id: 'credentials', header: 'Credentials', cell: (a) => <StatusPill domain="credential" value={a.credentialStatus} /> },
            { id: 'assignment', header: 'Assignment', cell: (a) => a.assignmentSummary ?? <span className="text-muted">—</span> },
            { id: 'due', header: 'Due', cell: (a) => <span className="num">{a.dueAt ? formatDateTime(a.dueAt, tz) : '—'}</span> },
          ]}
        />
      </Panel>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {t.credentialsVisible ? (
          <div className="stack">
            {t.installerRecords.length === 0 ? (
              <Panel title="Installer record">
                <EmptyState compact title="No installer on this job" />
              </Panel>
            ) : (
              t.installerRecords.map((r) => (
                <Panel key={r.memberId} title={t.installerRecords.length > 1 ? `Installer record • ${r.name}` : 'Installer record'}>
                  <KeyValueList>
                    <KeyValue label="Name" value={r.name} />
                    <KeyValue label="Accreditation" value={r.accreditation ?? 'Not recorded'} />
                    <KeyValue label="Scope" value={r.scopeLabel ?? 'Not recorded'} />
                    <KeyValue label="Valid until" value={r.validUntil ? formatDate(r.validUntil) : 'Not recorded'} />
                  </KeyValueList>
                </Panel>
              ))
            )}
          </div>
        ) : null}
        <Panel title="Assignment history">
          {t.history.length === 0 ? (
            <EmptyState compact icon={Bell} title="Nothing sent yet" description="The crew is notified when the job is assigned." />
          ) : (
            <div>
              {t.history.map((h) => (
                <Item
                  key={h.id}
                  leading={<Mark icon={h.type === 'crew_notified' ? Users : h.type === 'task_reassigned' ? Users : Bell} tone={HISTORY_TONES[h.state] ?? 'n'} />}
                  title={h.title}
                  description={[formatDateTime(h.at, tz), h.actorName, h.detail].filter(Boolean).join(' • ')}
                  trailing={<Pill tone={HISTORY_TONES[h.state] ?? 'n'}>{HISTORY_LABELS[h.state] ?? h.state}</Pill>}
                  to={h.type === 'crew_notified' ? `/jobs/${jobId}/activity?eventType=assignments` : undefined}
                />
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
