import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { ArrowLeft, ArrowRight, Crown, Info, MoreHorizontal, Plus, Save, UserPlus, X } from 'lucide-react';
import { newIdempotencyKey } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  DateInput,
  ErrorState,
  Field,
  formatDate,
  formatDateTime,
  formatTime,
  IconButton,
  KeyValue,
  KeyValueList,
  Menu,
  Modal,
  Panel,
  Pill,
  Select,
  SkeletonText,
  StatusPill,
  Table,
  Textarea,
  useToast,
} from '@solara/ui';
import { useWizard } from '../jobs';
import { saveProblem } from '../jobs/wizard/saveErrors';
import { AddMemberModal } from './AddMemberModal';
import {
  useAssignmentPlan,
  useReassign,
  useSaveAssignmentPlan,
  type AssignmentPlanResponse,
  type AvailabilityView,
  type CreateReassignmentInput,
  type CredentialCheckView,
  type JobRole,
  type PlanGroupView,
} from './api';
import { availabilityNote, ineligibleText, JOB_ROLE_LABELS } from './labels';
import { localDate, localTime, quarterHours, zonedInstant } from './time';

interface WorkingMember {
  memberId: string;
  name: string;
  jobRole: JobRole;
  isPrimary: boolean;
  credentialCheck: CredentialCheckView | null;
  availability: AvailabilityView | null;
  assignmentSummary: string | null;
  dueAt: string | null;
  isNew: boolean;
}
interface Working {
  team: WorkingMember[];
  groups: Record<string, { assigneeMemberId: string | null; dueAt: string | null }>;
  start: string | null;
  end: string | null;
}

function workingFrom(plan: AssignmentPlanResponse): Working {
  return {
    team: plan.team.map((m) => ({ ...m, isNew: false })),
    groups: Object.fromEntries(plan.groups.map((g) => [g.code, { assigneeMemberId: g.assigneeMemberId, dueAt: g.dueAt }])),
    start: plan.arrival.scheduledStartAt,
    end: plan.arrival.scheduledEndAt,
  };
}

/** C07 Team and assignments (`/jobs/:jobId/edit/team`). Drafts save every change; assigned jobs stage a reassignment. */
export default function TeamStep() {
  const wizard = useWizard();
  const job = wizard.job!;
  const plan = useAssignmentPlan(job.id);
  if (plan.isPending) return <SkeletonText lines={12} />;
  if (plan.isError) return <ErrorState error={plan.error} thing="team plan" onRetry={() => void plan.refetch()} />;
  return <TeamPlan key={`${plan.data.jobId}-${plan.data.status}`} plan={plan.data} />;
}

function TeamPlan({ plan }: { plan: AssignmentPlanResponse }) {
  const wizard = useWizard();
  const navigate = useNavigate();
  const toast = useToast();
  const me = useMe();
  const canAssign = useCan('jobs.assign');
  const restricted = Boolean((me.company as { restricted?: boolean } | null)?.restricted);
  const editable = canAssign && !restricted;
  const reassigning = plan.reassignment;
  const tz = plan.timezone;
  const save = useSaveAssignmentPlan(plan.jobId);
  const reassign = useReassign(plan.jobId);
  const [working, setWorking] = useState<Working>(() => workingFrom(plan));
  const [adding, setAdding] = useState(false);
  const [dueFor, setDueFor] = useState<PlanGroupView | null>(null);
  const [arrivalOpen, setArrivalOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  // Drafts: the server plan is the truth after every save.
  useEffect(() => {
    if (!reassigning) setWorking(workingFrom(plan));
  }, [plan, reassigning]);

  const fieldGroups = plan.groups.filter((g) => g.kind === 'field' && g.applicable);
  const defaultDue = (g: PlanGroupView) => {
    const time = g.defaultDueTime ?? plan.arrival.defaultEnd;
    return plan.installationDate && time ? zonedInstant(plan.installationDate, time, tz) : null;
  };
  const defaultArrival = (time: string | null) => (plan.installationDate && time ? zonedInstant(plan.installationDate, time, tz) : null);
  const sameInstant = (a: string | null, b: string | null) => (a && b ? new Date(a).getTime() === new Date(b).getTime() : a === b);

  // ------------------------------------------------------------ draft saves
  const persist = async (next: Working) => {
    setWorking(next);
    setBanner(null);
    wizard.setSaveState('saving');
    try {
      await save.mutateAsync({
        expectedVersion: plan.version,
        team: next.team.map((m) => ({ memberId: m.memberId, jobRole: m.jobRole, isPrimary: m.isPrimary })),
        groups: plan.groups
          .filter((g) => g.kind === 'field')
          .map((g) => {
            const w = next.groups[g.code] ?? { assigneeMemberId: null, dueAt: null };
            return { code: g.code, assigneeMemberId: w.assigneeMemberId, dueAt: w.dueAt && !sameInstant(w.dueAt, defaultDue(g)) ? w.dueAt : null };
          }),
        scheduledStartAt: next.start && !sameInstant(next.start, defaultArrival(plan.arrival.defaultStart)) ? next.start : null,
        scheduledEndAt: next.end && !sameInstant(next.end, defaultArrival(plan.arrival.defaultEnd)) ? next.end : null,
      });
      setFieldErrors({});
      wizard.setSaveState('saved');
    } catch (e) {
      const problem = saveProblem(e, 'team plan');
      setFieldErrors(problem.fieldErrors);
      setBanner(problem.message);
      wizard.setSaveState('failed');
      setWorking(workingFrom(plan));
      if (problem.stale) void wizard.reload();
    }
  };
  const change = (next: Working) => (reassigning ? setWorking(next) : void persist(next));

  // ------------------------------------------------------------ edits
  const addMember = (memberId: string, name: string, jobRole: JobRole, credentialCheck: CredentialCheckView, availability: AvailabilityView) => {
    setAdding(false);
    const isPrimary = jobRole === 'installer' && !working.team.some((m) => m.isPrimary);
    change({ ...working, team: [...working.team, { memberId, name, jobRole, isPrimary, credentialCheck, availability, assignmentSummary: null, dueAt: null, isNew: true }] });
  };
  const removeMember = (m: WorkingMember) => {
    const team = working.team.filter((x) => !(x.memberId === m.memberId && x.jobRole === m.jobRole));
    if (m.isPrimary) {
      const nextLead = team.find((x) => x.jobRole === 'installer');
      if (nextLead) nextLead.isPrimary = true;
    }
    const stillOn = team.some((x) => x.memberId === m.memberId);
    const groups = Object.fromEntries(Object.entries(working.groups).map(([code, g]) => [code, !stillOn && g.assigneeMemberId === m.memberId ? { ...g, assigneeMemberId: null } : g]));
    change({ ...working, team, groups });
  };
  const makeLead = (m: WorkingMember) => change({ ...working, team: working.team.map((x) => ({ ...x, isPrimary: x.memberId === m.memberId && x.jobRole === 'installer' })) });
  const setAssignee = (code: string, memberId: string) => change({ ...working, groups: { ...working.groups, [code]: { ...working.groups[code]!, assigneeMemberId: memberId || null } } });
  const setDue = (code: string, dueAt: string) => change({ ...working, groups: { ...working.groups, [code]: { ...working.groups[code]!, dueAt } } });

  // ------------------------------------------------------------ reassignment (assigned jobs)
  const changes = useMemo(() => {
    const original = workingFrom(plan);
    const label = (id: string | null) => working.team.find((m) => m.memberId === id)?.name ?? plan.team.find((m) => m.memberId === id)?.name ?? 'Unassigned';
    const lines: string[] = [];
    const body: Omit<CreateReassignmentInput, 'expectedVersion' | 'reason'> = { changes: [] };
    const added = working.team.filter((m) => m.isNew);
    if (added.length) {
      body.addMembers = added.map((m) => ({ memberId: m.memberId, jobRole: m.jobRole }));
      added.forEach((m) => lines.push(`Add ${m.name} as ${JOB_ROLE_LABELS[m.jobRole].toLowerCase()}`));
    }
    const removed = original.team.filter((o) => !working.team.some((m) => m.memberId === o.memberId));
    if (removed.length) {
      body.removeMemberIds = [...new Set(removed.map((m) => m.memberId))];
      removed.forEach((m) => lines.push(`Take ${m.name} off the job`));
    }
    const lead = working.team.find((m) => m.isPrimary);
    if (lead && !original.team.some((o) => o.isPrimary && o.memberId === lead.memberId)) {
      body.leadMemberId = lead.memberId;
      lines.push(`${lead.name} becomes the lead installer`);
    }
    for (const g of fieldGroups) {
      const before = original.groups[g.code]!;
      const after = working.groups[g.code]!;
      const moved = before.assigneeMemberId !== after.assigneeMemberId;
      const dueMoved = !sameInstant(before.dueAt, after.dueAt);
      if ((!moved && !dueMoved) || !after.assigneeMemberId) continue;
      body.changes.push({ groupCode: g.code, fromMemberId: before.assigneeMemberId, toMemberId: after.assigneeMemberId, ...(dueMoved && after.dueAt ? { dueAt: after.dueAt } : {}) });
      lines.push(moved ? `${g.label}: ${label(before.assigneeMemberId)} → ${label(after.assigneeMemberId)}` : `${g.label}: due ${formatDateTime(after.dueAt, tz)}`);
    }
    return { lines, body };
  }, [working, plan, fieldGroups, tz]);

  // ------------------------------------------------------------ render helpers
  const team = working.team;
  const memberDue = (m: WorkingMember) => {
    const owned = fieldGroups.filter((g) => working.groups[g.code]?.assigneeMemberId === m.memberId).map((g) => working.groups[g.code]!.dueAt).filter((d): d is string => !!d);
    return owned.sort()[0] ?? m.dueAt;
  };
  const blocking = plan.team.filter((m) => !['verified', 'not_required'].includes(m.credentialCheck.status));
  const unassignedError = (code: string) => fieldErrors[`groups.${plan.groups.findIndex((g) => g.code === code)}.assigneeMemberId`]?.join(' ') ?? plan.issues.find((i) => i.field === `groups.${code}`)?.message;
  const installers = team.filter((m) => m.jobRole === 'installer');
  const range = (s: string, e: string) => `${formatTime(s, tz, { zone: false })}–${formatTime(e, tz, { zone: false })}`;

  return (
    <div className="stack">
      {!plan.templateVersion ? (
        <Alert tone="r" title="No published checklist for this job type">
          {plan.templateMessage ?? 'Assignment is blocked until the platform team publishes one.'}
        </Alert>
      ) : null}
      {restricted ? <Alert tone="y">Your company account is restricted. New assignments are paused until it is renewed.</Alert> : null}
      {!canAssign ? <Alert tone="b">You need permission to assign jobs. You can view the plan.</Alert> : null}
      {banner ? <Alert tone="r">{banner}</Alert> : null}
      {blocking.map((m) => (
        <Alert key={`${m.memberId}-${m.jobRole}`} tone="r">
          {m.credentialCheck.reason ?? `${m.name} can’t be assigned as ${m.jobRoleLabel.toLowerCase()}.`}
        </Alert>
      ))}

      <Panel
        title="Assign the installation team"
        flush
        actions={
          editable ? (
            <div className="row gap-2">
              <Button variant="link" icon={Plus} onClick={() => setAdding(true)}>
                Add team member
              </Button>
              {!reassigning ? (
                <ButtonLink variant="link" icon={UserPlus} to={`/team/invite?returnTo=${encodeURIComponent(`/jobs/${plan.jobId}/edit/team`)}`}>
                  Invite team member
                </ButtonLink>
              ) : null}
            </div>
          ) : null
        }
      >
        <Table
          caption="Installation team"
          rows={team}
          getRowId={(m) => `${m.memberId}-${m.jobRole}`}
          empty={
            <div className="stack items-center gap-2 p-6 text-center">
              <span>No one is on this job yet.</span>
              {editable ? (
                <Button icon={Plus} onClick={() => setAdding(true)}>
                  Add team member
                </Button>
              ) : null}
            </div>
          }
          columns={[
            {
              id: 'member',
              header: 'Team member',
              cell: (m) => {
                const note = m.availability ? availabilityNote(m.availability, range) : null;
                return (
                  <div className="stack gap-0.5">
                    <span className="row gap-2">
                      <b>{m.name}</b>
                      {m.isPrimary ? <Pill tone="n">Lead</Pill> : null}
                      {m.isNew ? <Pill tone="b">New</Pill> : null}
                    </span>
                    {note ? (
                      m.availability?.status === 'booked' ? (
                        <Pill tone="y" className="self-start">
                          {note}
                        </Pill>
                      ) : (
                        <span className="text-caption text-muted">{note}</span>
                      )
                    ) : null}
                  </div>
                );
              },
            },
            { id: 'role', header: 'Role', cell: (m) => JOB_ROLE_LABELS[m.jobRole] },
            { id: 'credentials', header: 'Credentials', cell: (m) => (m.credentialCheck ? <StatusPill domain="credentialCheck" value={m.credentialCheck.status} /> : null) },
            { id: 'assignment', header: 'Assignment', cell: (m) => m.assignmentSummary ?? <span className="text-muted">—</span> },
            { id: 'due', header: 'Due', cell: (m) => <span className="num">{memberDue(m) ? formatDateTime(memberDue(m), tz) : '—'}</span> },
            {
              id: 'actions',
              header: 'Actions',
              hideHeader: true,
              align: 'right',
              cell: (m) =>
                editable ? (
                  <span className="row justify-end gap-1">
                    {m.jobRole === 'installer' && !m.isPrimary ? (
                      <Menu
                        label={`More for ${m.name}`}
                        trigger={(props) => <IconButton {...props} label={`More for ${m.name}`} icon={MoreHorizontal} size="sm" />}
                        items={[{ id: 'lead', label: 'Make lead installer', icon: Crown, onSelect: () => makeLead(m) }]}
                      />
                    ) : null}
                    <IconButton label={`Remove ${m.name} from this job`} icon={X} size="sm" onClick={() => removeMember(m)} />
                  </span>
                ) : null,
            },
          ]}
        />
      </Panel>

      <div className="grid items-start gap-4 lg:grid-cols-[1.55fr_1fr]">
        <Panel title="Assign standard tasks">
          <div className="stack">
            <div className="grid gap-4 sm:grid-cols-2">
              {fieldGroups.map((g) => {
                const w = working.groups[g.code] ?? { assigneeMemberId: null, dueAt: null };
                const eachInstaller = g.perInstaller && installers.length > 1;
                const people = [...new Map(team.map((m) => [m.memberId, m])).values()];
                const options = people.map((m) => {
                  const roles = team.filter((x) => x.memberId === m.memberId).map((x) => x.jobRole);
                  const ok = roles.some((r) => g.eligibleRoles.includes(r));
                  return { value: m.memberId, label: ok ? m.name : `${m.name} — ${ineligibleText(roles[0]!, g.label)}`, disabled: !ok };
                });
                const error = !w.assigneeMemberId && !eachInstaller ? (unassignedError(g.code) ?? 'Choose a team member') : unassignedError(g.code);
                return (
                  <div key={g.code} className="stack gap-1">
                    <Field label={g.label} error={team.length ? error : undefined} hint={!editable ? 'You need permission to assign jobs' : undefined}>
                      {eachInstaller ? (
                        <span className="cell">Each installer</span>
                      ) : (
                        <Select value={w.assigneeMemberId ?? ''} placeholder="Choose a team member" options={options} disabled={!editable} onChange={(e) => setAssignee(g.code, e.target.value)} />
                      )}
                    </Field>
                    {w.dueAt ? (
                      editable ? (
                        <Button variant="link" className="self-start text-caption" onClick={() => setDueFor(g)} aria-label={`Change due time for ${g.label}: ${formatDateTime(w.dueAt, tz)}`}>
                          Due {formatDateTime(w.dueAt, tz)}
                        </Button>
                      ) : (
                        <span className="text-caption text-muted">Due {formatDateTime(w.dueAt, tz)}</span>
                      )
                    ) : null}
                  </div>
                );
              })}
            </div>
            {plan.templateVersion ? (
              <Alert tone="b" icon={Info} title={`Shared checklist • ${plan.templateVersion.label}`}>
                You can change assignees and due dates. Super Admin maintains task definitions.
              </Alert>
            ) : null}
          </div>
        </Panel>
        <Panel dark eyebrow="Dispatch preview">
          <KeyValueList>
            <KeyValue label="Crew" value={`${new Set(team.map((m) => m.memberId)).size} ${new Set(team.map((m) => m.memberId)).size === 1 ? 'person' : 'people'}`} />
            <KeyValue
              label="Arrival"
              value={
                <span className="row gap-2">
                  {working.start ? formatTime(working.start, tz) : <span className="red">Not set</span>}
                  {editable && !reassigning ? (
                    <Button variant="link" onClick={() => setArrivalOpen(true)} aria-label="Change arrival time">
                      Change
                    </Button>
                  ) : null}
                </span>
              }
            />
            <KeyValue label="Panel scans" value={plan.preview.panelScans ?? 'Not required'} />
            <KeyValue label="Battery scans" value={plan.preview.batteryScans ?? 'Not required'} />
            <KeyValue label="Signature roles" value={plan.preview.signatureRoles} />
          </KeyValueList>
        </Panel>
      </div>

      <div className="between mt-2 flex-wrap gap-2">
        <div>
          {wizard.previousPath ? (
            <ButtonLink to={wizard.previousPath} icon={ArrowLeft}>
              Back
            </ButtonLink>
          ) : null}
        </div>
        <div className="row gap-2">
          {reassigning ? (
            <>
              <ButtonLink to={`/jobs/${plan.jobId}/team`}>Cancel</ButtonLink>
              <Button variant="primary" icon={Save} disabled={!editable || changes.lines.length === 0} onClick={() => setConfirming(true)}>
                Save changes
              </Button>
            </>
          ) : wizard.nextPath ? (
            <Button variant="primary" iconAfter={ArrowRight} pending={save.isPending} pendingLabel="Saving…" onClick={() => void navigate(wizard.nextPath!)}>
              Continue
            </Button>
          ) : null}
        </div>
      </div>

      <AddMemberModal
        jobId={plan.jobId}
        open={adding}
        onClose={() => setAdding(false)}
        taken={team.map((m) => ({ memberId: m.memberId, jobRole: m.jobRole }))}
        onAdd={(c, role) => addMember(c.memberId, c.name, role, c.credentialCheck, c.availability)}
      />
      {dueFor ? <DueModal group={dueFor} tz={tz} value={working.groups[dueFor.code]?.dueAt ?? defaultDue(dueFor)} onClose={() => setDueFor(null)} onSave={(v) => (setDueFor(null), setDue(dueFor.code, v))} /> : null}
      {arrivalOpen ? (
        <ArrivalModal
          tz={tz}
          date={plan.installationDate}
          start={working.start}
          end={working.end}
          onClose={() => setArrivalOpen(false)}
          onSave={(start, end) => {
            setArrivalOpen(false);
            change({ ...working, start, end });
          }}
        />
      ) : null}
      {confirming ? (
        <ReassignModal
          lines={changes.lines}
          pending={reassign.isPending}
          onClose={() => setConfirming(false)}
          onConfirm={async (reason) => {
            try {
              const res = await reassign.mutateAsync({ ...changes.body, expectedVersion: wizard.job!.version, reason, idempotencyKey: newIdempotencyKey() });
              toast.success(res.tasksMoved ? `${res.tasksMoved} ${res.tasksMoved === 1 ? 'task' : 'tasks'} reassigned. Former and new owners were notified.` : 'Team updated. Everyone affected was notified.');
              void navigate(`/jobs/${plan.jobId}/team`);
            } catch (e) {
              setConfirming(false);
              const problem = saveProblem(e, 'reassignment');
              setBanner(Object.values(problem.fieldErrors).flat()[0] ?? problem.message);
              if (problem.stale) void wizard.reload();
            }
          }}
        />
      ) : null}
    </div>
  );
}

function DueModal({ group, tz, value, onClose, onSave }: { group: PlanGroupView; tz: string; value: string | null; onClose: () => void; onSave: (iso: string) => void }) {
  const [date, setDate] = useState(value ? localDate(value, tz) : '');
  const [time, setTime] = useState(value ? localTime(value, tz) : '');
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time);
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Due time for ${group.label.toLowerCase()}`}
      description="Site time."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!valid} onClick={() => onSave(zonedInstant(date, time, tz))}>
            Set due time
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Date" required>
          <DateInput value={date} onChange={setDate} />
        </Field>
        <Field label="Time" required>
          <Select value={time} placeholder="Choose a time" options={quarterHours(0, 23 * 60 + 45)} onChange={(e) => setTime(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function ArrivalModal({ tz, date, start, end, onClose, onSave }: { tz: string; date: string | null; start: string | null; end: string | null; onClose: () => void; onSave: (start: string, end: string) => void }) {
  const [s, setS] = useState(start ? localTime(start, tz) : '');
  const [e, setE] = useState(end ? localTime(end, tz) : '');
  const ordered = s && e && e > s;
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Arrival"
      description={date ? `On ${formatDate(date)}, site time.` : 'Set the installation date first.'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!date || !ordered} onClick={() => date && onSave(zonedInstant(date, s, tz), zonedInstant(date, e, tz))}>
            Save arrival
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Arrival" required>
          <Select value={s} placeholder="Choose a time" options={quarterHours(5 * 60, 20 * 60)} onChange={(x) => setS(x.target.value)} />
        </Field>
        <Field label="Expected finish" required error={s && e && !ordered ? 'The expected finish must be after the arrival time.' : undefined}>
          <Select value={e} placeholder="Choose a time" options={quarterHours(6 * 60, 22 * 60)} onChange={(x) => setE(x.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function ReassignModal({ lines, pending, onClose, onConfirm }: { lines: string[]; pending: boolean; onClose: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const error = touched && !reason.trim() ? 'Enter the reason for the change.' : undefined;
  return (
    <Modal
      open
      onClose={onClose}
      busy={pending}
      title="Reassign tasks?"
      description="Only open tasks move. Accepted evidence keeps its attribution. Former and new owners are notified."
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            variant="primary"
            pending={pending}
            pendingLabel="Saving…"
            onClick={() => {
              setTouched(true);
              if (reason.trim()) onConfirm(reason.trim());
            }}
          >
            Reassign tasks
          </Button>
        </>
      }
    >
      <div className="stack">
        <ul className="stack gap-1">
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <Field label="Reason" required error={error}>
          <Textarea value={reason} maxLength={500} rows={3} onChange={(e) => setReason(e.target.value)} onBlur={() => setTouched(true)} />
        </Field>
      </div>
    </Modal>
  );
}
