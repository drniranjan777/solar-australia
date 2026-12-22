import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { AlertTriangle, CircleCheck, Images, ImageOff, Lock, MapPin, Send, ShieldAlert, Smartphone } from 'lucide-react';
import { useCan } from '@solara/api-client/react';
import { Alert, Button, ButtonLink, EmptyState, ErrorState, formatDistance, formatTime, Icon, Panel, Pill, SkeletonText, TONE_ICONS, Table, toWords } from '@solara/ui';
import { useRouteExists } from '../jobs';
import { useRequirements, type RequirementGroup, type TaskDetail } from './api';
import { FieldPreviewDrawer } from './FieldPreviewDrawer';
import { REQUIREMENT_LABELS, REQUIREMENT_TONES, SLOT_STATE } from './labels';

/** C12 Evidence requirements (`/jobs/:jobId/requirements?focus=`): the generated checklist beside the focused requirement. */
export default function RequirementsTab() {
  const { jobId = '' } = useParams();
  const [params] = useSearchParams();
  const focus = params.get('focus') ?? '';
  const req = useRequirements(jobId, focus);
  const [preview, setPreview] = useState(false);

  if (req.isPending) return <SkeletonText lines={12} />;
  if (req.isError) return <ErrorState error={req.error} thing="requirements" onRetry={() => void req.refetch()} />;
  const r = req.data;
  const openPreview = (
    <Button icon={Smartphone} onClick={() => setPreview(true)} disabled={!r.generated}>
      Open field view
    </Button>
  );

  if (!r.generated) {
    return (
      <Panel title={r.title} actions={openPreview}>
        <EmptyState
          compact
          title="Checklist not generated yet"
          description={`Tasks are created from ${r.templateVersion ? r.templateVersion.label : 'the published checklist'} when the job is assigned.`}
          actions={
            <ButtonLink to={`/jobs/${jobId}/edit/team`} variant="primary">
              Assign team
            </ButtonLink>
          }
        />
      </Panel>
    );
  }

  const allDone = r.totalGroups > 0 && r.completedGroups === r.totalGroups;
  return (
    <div className="stack">
      <div className="row justify-end">{openPreview}</div>
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_1.68fr]">
        <Panel title={r.title} actions={<Pill tone={allDone ? 'g' : 'y'}>{`${r.completedGroups} of ${r.totalGroups}`}</Pill>}>
          <ul className="stack gap-0" aria-label="Checklist groups">
            {r.groups.map((g) => (
              <li key={g.key}>
                <GroupLink jobId={jobId} group={g} focused={r.focus?.taskId ? g.taskIds.includes(r.focus.taskId) : false} />
              </li>
            ))}
          </ul>
        </Panel>
        {allDone ? (
          <Panel title="All requirements complete" actions={<Pill tone="g">{`${r.completedGroups} of ${r.totalGroups}`}</Pill>}>
            <Alert tone="g" icon={CircleCheck} title="Field evidence complete">
              All required items are received and synced. Accept or flag items before approval.
            </Alert>
          </Panel>
        ) : r.focus ? (
          <FocusPanel jobId={jobId} task={r.focus} tz={r.timezone} />
        ) : null}
      </div>
      <FieldPreviewDrawer jobId={jobId} open={preview} onClose={() => setPreview(false)} />
    </div>
  );
}

function GroupLink({ jobId, group: g, focused }: { jobId: string; group: RequirementGroup; focused: boolean }) {
  const exists = useRouteExists();
  const tone = REQUIREMENT_TONES[g.state];
  const icon = g.state === 'not_started' ? Lock : TONE_ICONS[tone];
  const focusTo = `/jobs/${jobId}/requirements?focus=${g.primaryTaskId}`;
  const preferred = g.state === 'complete' ? `/jobs/${jobId}/photos?taskId=${g.primaryTaskId}` : g.state === 'attention' ? `/jobs/${jobId}/audit?taskId=${g.primaryTaskId}` : focusTo;
  // Photos (C13) and Audit (C16) register later; until then the group focuses here instead of a 404.
  const to = exists(preferred) ? preferred : focusTo;
  const muted = g.state === 'not_required' || g.state === 'not_started';
  return (
    <Link
      to={to}
      className={`between gap-3 border-b border-border py-2 ${muted ? 'text-muted' : ''} ${g.state === 'attention' ? 'red' : g.state === 'complete' ? 'brand-text' : ''} ${focused ? 'font-bold' : ''}`}
      aria-current={focused ? 'true' : undefined}
      aria-label={`${g.label}: ${REQUIREMENT_LABELS[g.state]}${g.state === 'not_required' ? '' : `, ${g.received} of ${g.required}`}`}
    >
      <span className="row gap-2">
        <Icon icon={icon} size={16} />
        <span className="stack gap-0.5">
          <span>{g.label}</span>
          {g.state === 'not_required' && g.notRequiredReason ? <span className="text-caption">{g.notRequiredReason}</span> : null}
        </span>
      </span>
      <b className="num">{g.state === 'not_required' ? 'Not required' : g.state === 'not_started' && g.received === 0 ? 'Not started' : `${g.received} / ${g.required}`}</b>
    </Link>
  );
}

/** Consecutive complete slots collapse into one range row; missing and flagged slots stay on their own row. */
function slotRows(task: TaskDetail) {
  const rows: Array<{ key: string; label: string; record: string; state: string; assetId: string | null }> = [];
  let run: TaskDetail['slots'] = [];
  const flush = () => {
    if (!run.length) return;
    if (run.length === 1) rows.push({ key: `s${run[0]!.slotNo}`, label: String(run[0]!.slotNo).padStart(2, '0'), record: run[0]!.record ?? run[0]!.label, state: 'complete', assetId: run[0]!.assetId });
    else {
      const first = String(run[0]!.slotNo).padStart(2, '0');
      const last = String(run.at(-1)!.slotNo).padStart(2, '0');
      rows.push({ key: `r${first}`, label: `${first}–${last}`, record: `${toWords(run.length, { capitalise: true })} received`, state: 'complete', assetId: null });
    }
    run = [];
  };
  for (const s of task.slots) {
    if (s.state === 'complete' && s.assetId !== task.latest?.assetId) run.push(s);
    else {
      flush();
      rows.push({
        key: `s${s.slotNo}`,
        label: String(s.slotNo).padStart(2, '0'),
        record: s.record ?? (s.state === 'missing' ? (task.evidenceType === 'serial_scan' ? 'No serial received' : 'Nothing received') : s.label),
        state: s.state,
        assetId: s.assetId,
      });
    }
  }
  flush();
  return rows;
}

function FocusPanel({ jobId, task, tz }: { jobId: string; task: TaskDetail; tz: string }) {
  const canCorrect = useCan(['evidence.return', 'evidence.raise_issue'], { mode: 'any' });
  const exists = useRouteExists();
  const photosRoute = exists(`/jobs/${jobId}/photos`);
  const photoRoute = (assetId: string) => exists(`/jobs/${jobId}/photos/${assetId}`);
  const auditRoute = exists(`/jobs/${jobId}/audit`);
  const missing = Math.max(0, task.required - task.received);
  const missingSlots = task.slots.filter((s) => s.state === 'missing' || s.state === 'flagged' || s.state === 'duplicate').map((s) => String(s.slotNo).padStart(2, '0'));
  const unit = task.slotNoun.toLowerCase().replace(/s$/, '');
  const tone = REQUIREMENT_TONES[task.state];
  const latest = task.latest;
  return (
    <Panel
      title={task.groupLabel}
      actions={
        <Pill tone={tone} icon={TONE_ICONS[tone]}>
          {task.state === 'not_required' ? 'Not required' : `${task.received} / ${task.required}`}
        </Pill>
      }
    >
      <div className="stack">
        {task.historicMissing ? (
          <Alert tone="r" icon={AlertTriangle} title="Historic stage evidence missing">
            This stage has passed. Retakes and backdating are blocked. Escalate for compliance assessment.
          </Alert>
        ) : task.state === 'not_required' ? (
          <Alert tone="b" title="Not required">
            {task.notRequiredReason ?? 'Not required for this job.'}
          </Alert>
        ) : missing > 0 && task.received > 0 ? (
          <Alert tone="r" icon={AlertTriangle} title={`${missing} ${missing === 1 ? unit : `${unit}s`} outstanding`}>
            {`${toWords(task.received, { capitalise: true })} ${task.received === 1 ? 'item was' : 'items were'} received.`}
            {missingSlots.length ? ` Review ${unit} ${missingSlots.join(', ')} before approving.` : ''}
          </Alert>
        ) : null}
        {latest ? (
          <div className="between flex-wrap gap-2">
            <span className="stack gap-0.5">
              <b>{latest.serial ?? latest.slotLabel ?? task.label}</b>
              <span className="text-caption text-muted">
                {[latest.capturedByName, formatTime(latest.capturedAt, tz), latest.distanceM !== null ? `${formatDistance(latest.distanceM)} from site` : null].filter(Boolean).join(' • ')}
              </span>
            </span>
            {photoRoute(latest.assetId) ? (
              <ButtonLink variant="link" icon={MapPin} to={`/jobs/${jobId}/photos/${latest.assetId}`}>
                View GPS
              </ButtonLink>
            ) : null}
          </div>
        ) : task.state !== 'not_required' ? (
          <div className="stack items-center gap-1 rounded border border-dashed border-border p-6 text-center">
            <Icon icon={ImageOff} size={22} />
            <b>No evidence received yet</b>
            <span className="text-caption text-muted">Capture time, location, accuracy and distance appear here once the field app syncs.</span>
          </div>
        ) : null}
        {task.slots.length ? (
          <Table
            caption={task.slotNoun}
            size="small"
            rows={slotRows(task)}
            getRowId={(s) => s.key}
            getRowHref={(s) => (s.assetId && photoRoute(s.assetId) ? `/jobs/${jobId}/photos/${s.assetId}` : null)}
            columns={[
              { id: 'slot', header: task.slotNoun, cell: (s) => <span className="num">{s.label}</span> },
              { id: 'record', header: 'Record', cell: (s) => s.record },
              {
                id: 'state',
                header: 'State',
                cell: (s) => {
                  const spec = SLOT_STATE[s.state] ?? { tone: 'n' as const, label: s.state };
                  return (
                    <Pill tone={spec.tone} icon={TONE_ICONS[spec.tone]}>
                      {spec.label}
                    </Pill>
                  );
                },
              },
            ]}
          />
        ) : null}
        <div className="between flex-wrap gap-2">
          {photosRoute ? (
            <ButtonLink icon={Images} to={`/jobs/${jobId}/photos?taskId=${task.taskId}`}>
              All photos
            </ButtonLink>
          ) : (
            <span />
          )}
          {!auditRoute ? (
            (task.historicMissing || (canCorrect && task.state !== 'not_required')) ? (
              <span className="text-caption text-muted">Corrections and compliance escalations open from the evidence review screens, which aren’t available yet.</span>
            ) : null
          ) : task.historicMissing ? (
            <ButtonLink variant="primary" icon={ShieldAlert} to={`/jobs/${jobId}/audit?taskId=${task.taskId}&mode=escalate`}>
              Escalate to compliance
            </ButtonLink>
          ) : canCorrect && task.state !== 'not_required' ? (
            <ButtonLink variant="primary" icon={Send} to={`/jobs/${jobId}/audit?taskId=${task.taskId}${missingSlots.length ? `&slots=${missingSlots.join(',')}` : ''}`}>
              Request correction
            </ButtonLink>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}
