import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Battery, ChevronRight, CircleCheck, History, Lock, LogOut, Pencil, Plug, ShieldCheck, Sun, Wrench, type LucideIcon } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useAuth, useCan, useMe } from '@solara/api-client/react';
import {
  Button,
  Mark,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Item,
  Page,
  PageHeading,
  Panel,
  Pill,
  SkeletonText,
  Switch,
  Table,
  Tabs,
  formatDateTime,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { useJobTypes, usePlatformSettings, useSettingsActions, type JobTypeItem, type PlatformSettingItem } from './api';
import { formatSettingValue } from './format';
import { SettingModal } from './SettingModal';
import { SettingsTabs } from './shared';
import { WorkspaceDefaultsPanel } from './WorkspaceDefaults';
import { useIntegrations } from '../integrations/api';
import { useUnsavedChangesGuard } from '../../lib/unsaved-changes';

function JobTypesPanel({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const jobTypes = useJobTypes();
  const { updateJobType } = useSettingsActions();
  const [turningOff, setTurningOff] = useState<JobTypeItem | null>(null);

  const turnOn = async (j: JobTypeItem) => {
    try {
      await updateJobType.mutateAsync({ code: j.code, enabled: true, rowVersion: j.rowVersion });
      toast.success(`${j.label} turned on`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : 'Something went wrong. Try again.');
    }
  };

  return (
    <Panel title="Job types" description="Turn job types on or off. Restricted types stay off for the pilot.">
      {jobTypes.isError ? (
        <ErrorState error={jobTypes.error} thing="job types" onRetry={() => void jobTypes.refetch()} />
      ) : !jobTypes.data ? (
        <SkeletonText lines={4} />
      ) : (
        <ul aria-label="Job types">
          {jobTypes.data.items.map((j) => (
            <li key={j.code}>
              <Item
                title={`${j.label} (${j.code})`}
                description={j.description}
                trailing={
                  <span className="row">
                    {j.restricted ? (
                      <Pill tone="n" icon={Lock}>
                        Restricted
                      </Pill>
                    ) : null}
                    <Switch
                      aria-label={`${j.label} enabled`}
                      checked={j.enabled}
                      disabled={!canManage || (j.restricted && !j.enabled) || updateJobType.isPending}
                      onChange={(ev) => (ev.target.checked ? void turnOn(j) : setTurningOff(j))}
                    />
                  </span>
                }
              />
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={!!turningOff}
        onClose={() => setTurningOff(null)}
        title={`Turn off ${turningOff?.label ?? ''}?`}
        description="Companies cannot create new jobs of this type. Existing jobs are not changed."
        confirmLabel="Turn off"
        tone="danger"
        requireReason
        reasonMinLength={5}
        pending={updateJobType.isPending}
        onConfirm={async (reason) => {
          const j = turningOff!;
          await updateJobType.mutateAsync({ code: j.code, enabled: false, reason, rowVersion: j.rowVersion });
          toast.success(`${j.label} turned off`);
        }}
      />
    </Panel>
  );
}

const JOB_TYPE_ICONS: Record<string, LucideIcon> = { sun: Sun, battery: Battery };

/** S21 "Enabled job types": the types companies can create jobs for (Active pills). */
function EnabledJobTypesPanel() {
  const jobTypes = useJobTypes();
  const canSeeChecklists = useCan(['platform.templates.read', 'platform.templates.manage', 'platform.templates.publish'], { mode: 'any' });
  const enabled = jobTypes.data?.items.filter((j) => j.enabled) ?? [];
  return (
    <Panel title="Enabled job types">
      {jobTypes.isError ? (
        <ErrorState error={jobTypes.error} thing="job types" onRetry={() => void jobTypes.refetch()} />
      ) : !jobTypes.data ? (
        <SkeletonText lines={2} />
      ) : enabled.length ? (
        <ul aria-label="Enabled job types">
          {enabled.map((j) => (
            <li key={j.code}>
              <Item
                leading={<Mark tone="g" icon={JOB_TYPE_ICONS[j.icon] ?? Wrench} />}
                title={j.label}
                description={j.description}
                to={canSeeChecklists ? '/checklist-templates' : undefined}
                trailing={
                  <Pill tone="g" icon={CircleCheck}>
                    Active
                  </Pill>
                }
              />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="No job types are enabled." compact />
      )}
    </Panel>
  );
}

/** S21 "Security": links to the support access and admin audit controls the user can open. */
function SecurityPanel() {
  const canSupport = useCan(['platform.support.request', 'platform.support.access'], { mode: 'any' });
  const canAudit = useCan('platform.audit.read');
  if (!canSupport && !canAudit) return null;
  return (
    <Panel title="Security">
      <ul aria-label="Security">
        {canSupport ? (
          <li>
            <Item leading={<Mark tone="g" icon={ShieldCheck} />} title="Support access" description="Time-limited grants" to="/support-access" trailing={<ChevronRight aria-hidden className="icon" />} />
          </li>
        ) : null}
        {canAudit ? (
          <li>
            <Item leading={<Mark tone="g" icon={History} />} title="Admin audit" description="Change history" to="/activity" trailing={<ChevronRight aria-hidden className="icon" />} />
          </li>
        ) : null}
      </ul>
    </Panel>
  );
}

/** S21 addition (UI-13): integration status, "{n} of 6 services connected". */
function ConnectionsPanel() {
  const integrations = useIntegrations();
  if (integrations.isError) return <ErrorState error={integrations.error} thing="integrations" onRetry={() => void integrations.refetch()} />;
  if (!integrations.data) return <SkeletonText lines={1} />;
  const total = integrations.data.items.length;
  const connected = integrations.data.connectedCount;
  return (
    <Panel title="Connections">
      <ul aria-label="Connections">
        <li>
          <Item
            leading={<Mark tone={connected < total ? 'y' : 'g'} icon={Plug} />}
            title="Integrations"
            description={`${connected} of ${total} services connected`}
            to="/integrations"
            trailing={<ChevronRight aria-hidden className="icon" />}
          />
        </li>
      </ul>
    </Panel>
  );
}

/**
 * S21 Platform settings (`/settings`): workspace defaults, enabled job types, security and connections as
 * designed; the full typed registry (UI-13) and the job type switches follow as "All settings".
 */
export default function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const settings = usePlatformSettings();
  const me = useMe();
  const { signOut } = useAuth();
  const canIntegrations = useCan('platform.integrations.manage');
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const [editing, setEditing] = useState<PlatformSettingItem | null>(null);
  const [dirty, setDirty] = useState(false);
  const guard = useUnsavedChangesGuard(dirty);
  const categories = settings.data?.categories ?? [];
  const category = params.get('category') ?? categories[0]?.value ?? '';
  const canManage = settings.data?.canManage ?? false;
  const rows = settings.data?.items.filter((i) => i.category === category) ?? [];

  const columns: TableColumn<PlatformSettingItem>[] = [
    {
      id: 'setting',
      header: 'Setting',
      cell: (s) => (
        <div>
          <b>{s.label}</b>
          <br />
          <small className="muted">{s.description}</small>
        </div>
      ),
    },
    { id: 'value', header: 'Value', cell: (s) => formatSettingValue(s) },
    {
      id: 'flags',
      header: 'Protection',
      cell: (s) =>
        s.locked ? (
          <Pill tone="n" icon={Lock}>
            Locked
          </Pill>
        ) : s.requiresStepUp ? (
          <Pill tone="y" icon={ShieldCheck}>
            Step-up
          </Pill>
        ) : (
          '—'
        ),
    },
    { id: 'updated', header: 'Last changed', cell: (s) => (s.updatedAt ? `${s.updatedBy?.name ?? 'System'} • ${formatDateTime(s.updatedAt, timeZone)}` : 'Default') },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      cell: (s) =>
        canManage && !s.locked ? (
          <Button variant="link" icon={Pencil} onClick={() => setEditing(s)} aria-label={`Edit ${s.label}`}>
            Edit
          </Button>
        ) : null,
    },
  ];

  return (
    <Page>
      <PageHeading
        title="Platform settings"
        description="Control business defaults, localisation and administrator access."
        actions={
          <Button icon={LogOut} onClick={() => void signOut()}>
            Sign out
          </Button>
        }
      />
      <SettingsTabs />
      {settings.isError ? (
        <ErrorState error={settings.error} thing="platform settings" onRetry={() => void settings.refetch()} />
      ) : !settings.data ? (
        <SkeletonText lines={8} />
      ) : (
        <>
          <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1.55fr) minmax(0, 1fr)', alignItems: 'start' }}>
            <WorkspaceDefaultsPanel settings={settings.data} onDirtyChange={setDirty} onReload={() => void settings.refetch()} onSaved={guard.release} />
            <div className="grid gap-[18px]" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
              <EnabledJobTypesPanel />
              <SecurityPanel />
              {canIntegrations ? <ConnectionsPanel /> : null}
            </div>
          </div>
          <Panel title="All settings" description="Every platform setting with its protection and last change. Each change is audited with its before and after value." flush>
            <Tabs
              label="Setting categories"
              items={categories.map((c) => ({ id: c.value, label: c.label, count: c.count }))}
              value={category}
              onChange={(id) => setParams({ category: id }, { replace: true })}
            >
              <Table
                caption={`${categories.find((c) => c.value === category)?.label ?? 'Settings'} settings`}
                columns={columns}
                rows={rows}
                getRowId={(s) => s.key}
                empty={<EmptyState title="No settings in this category." compact />}
              />
            </Tabs>
          </Panel>
        </>
      )}
      <JobTypesPanel canManage={canManage} />
      <SettingModal setting={editing} timeZones={settings.data?.timeZones ?? []} onClose={() => setEditing(null)} onReload={() => void settings.refetch()} />
      {guard.dialog}
    </Page>
  );
}
