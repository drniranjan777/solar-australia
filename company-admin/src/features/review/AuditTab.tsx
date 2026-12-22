import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { AlertTriangle, ArrowLeft, CircleCheck, CircleDot, Clock3, Flag, Lock, Send, ShieldAlert, Smartphone, Trash2 } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  Checkbox,
  DateInput,
  EmptyState,
  ErrorState,
  Field,
  FormErrorSummary,
  Panel,
  Photo,
  RadioGroup,
  Select,
  SkeletonText,
  StatusPill,
  Textarea,
  TextInput,
  Timeline,
  useToast,
} from '@solara/ui';
import { useAssetPreview, useCreateIssue, useDiscardIssue, useIssueForm, useJobIssues, useUpdateIssue, type FormTask, type IssueFormOptions, type NotifyChannel } from './api';
import { ApprovalPanel } from './ApprovalPanel';
import { FieldPreviewModal } from './FieldPreviewModal';
import { CHANNEL_LABELS, fromZonedInput, plural, toZonedInput } from './labels';

/** Draft autosave interval while the form has unsaved edits (C15). */
const AUTOSAVE_MS = 10_000;

type Mode = 'return' | 'escalate';
type Errors = Record<string, string[]>;

interface FormState {
  slots: string[];
  reasonCode: string;
  text: string;
  assigneeUserId: string;
  /** Due date (ISO YYYY-MM-DD, entered as DD/MM/YYYY) and time (HH:mm) in the company zone. */
  dueDate: string;
  dueTime: string;
  channels: NotifyChannel[];
}

const dueValue = (s: FormState) => `${s.dueDate}T${s.dueTime}`;

function withoutTask<T extends { taskId: string }>(b: T): Omit<T, 'taskId'> {
  const { taskId: _taskId, ...rest } = b;
  return rest;
}

const TONE_ICON = { g: CircleCheck, y: CircleDot, r: AlertTriangle, b: CircleDot, n: CircleDot } as const;

function initialState(form: IssueFormOptions, task: FormTask | undefined, params: URLSearchParams): FormState {
  // Deep links name slots by id or by two-digit slot number (evidence gallery and viewer use numbers).
  const slots = (params.get('slots') ?? '')
    .split(',')
    .map((ref) => task?.slots.find((s) => s.slotId === ref || (/^\d+$/.test(ref) && s.slotNo === Number(ref)))?.slotId)
    .filter((id): id is string => Boolean(id))
    .filter((id, index, all) => all.indexOf(id) === index);
  const reason = params.get('reason') ?? '';
  return {
    slots,
    reasonCode: form.reasons.some((r) => r.code === reason) || form.holdReasons.some((r) => r.code === reason) ? reason : '',
    text: '',
    assigneeUserId: task?.assigneeUserId && form.assignees.some((a) => a.userId === task.assigneeUserId) ? task.assigneeUserId : '',
    dueDate: toZonedInput(form.defaults.dueAt, form.timezone).slice(0, 10),
    dueTime: toZonedInput(form.defaults.dueAt, form.timezone).slice(11, 16),
    channels: form.defaults.notifyChannels,
  };
}

/**
 * Job workspace "Audit" tab (company-admin-2 C15 Request a correction, UI-JW-09): return named items of a
 * task to their assignee, or escalate a task to compliance review, and see every issue of the job.
 * Deep links from the evidence viewer and review pages pass ?taskId=&attemptId=&assetId=&slots=&mode=&reason=.
 */
export default function AuditTab() {
  const { jobId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const canReturn = useCan('evidence.return');
  const mode: Mode = params.get('mode') === 'escalate' ? 'escalate' : 'return';
  const taskId = params.get('taskId') ?? undefined;
  const returnIssueId = params.get('returnIssueId') ?? undefined;
  const issues = useJobIssues(jobId);
  const form = useIssueForm(jobId, taskId, returnIssueId);
  const create = useCreateIssue(jobId);
  const update = useUpdateIssue(jobId);
  const discard = useDiscardIssue(jobId);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [submitCount, setSubmitCount] = useState(0);
  const [state, setState] = useState<FormState | null>(null);

  const data = form.data;
  const task = useMemo(() => data?.tasks.find((t) => t.taskId === taskId) ?? (data?.tasks.length === 1 ? data.tasks[0] : undefined), [data, taskId]);
  // Reset when the task changes, not on refetch: saving a draft (by hand or autosave) keeps the edits.
  const formKey = task?.taskId ?? '';
  const dirty = useRef(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  useEffect(() => {
    if (data) setState(initialState(data, task, params));
    setErrors({});
    dirty.current = false;
    // Reset when the task changes, not on every refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formKey, Boolean(data)]);

  const setParam = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };

  const edit = (changes: Partial<FormState>) => {
    dirty.current = true;
    setState((s) => s && { ...s, ...changes });
  };
  const assignee = data?.assignees.find((a) => a.userId === state?.assigneeUserId);
  const reasons = mode === 'escalate' ? (data?.holdReasons ?? []) : (data?.reasons ?? []);

  const body = () => {
    const s = state!;
    const dueAt = fromZonedInput(dueValue(s), data!.timezone) ?? undefined;
    return {
      taskId: task!.taskId,
      attemptId: params.get('attemptId') ?? task!.latestAttemptId ?? undefined,
      assetId: params.get('assetId') ?? undefined,
      slots: s.slots,
      reasonCode: s.reasonCode,
      instructions: s.text.trim() || undefined,
      assigneeUserId: s.assigneeUserId || undefined,
      dueAt,
      notifyChannels: s.channels,
    };
  };

  const localErrors = (): Errors => {
    const s = state!;
    const out: Errors = {};
    if (!task) out.taskId = ['Choose a task.'];
    if (!s.reasonCode) out.reasonCode = ['Choose a reason.'];
    const text = s.text.trim();
    if (mode === 'escalate' ? text.length < 10 || text.length > 500 : text.length < 10 || text.length > 1000) {
      out[mode === 'escalate' ? 'details' : 'instructions'] = [mode === 'escalate' ? 'Explain what happened (10–500 characters).' : 'Write instructions of 10 to 1,000 characters.'];
    }
    if (mode === 'return') {
      if (!s.assigneeUserId) out.assigneeUserId = ['Choose who fixes this.'];
      const due = fromZonedInput(dueValue(s), data!.timezone);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s.dueDate)) out.dueAt = ['Enter the due date as DD/MM/YYYY.'];
      else if (!/^\d{2}:\d{2}$/.test(s.dueTime)) out.dueAt = ['Enter the due time as HH:mm.'];
      else if (!due || new Date(due).getTime() <= Date.now()) out.dueAt = ['Choose a due time in the future.'];
    }
    return out;
  };

  const fail = (e: unknown) => {
    if (isApiError(e) && Object.keys(e.fieldErrors).length) setErrors(e.fieldErrors);
    else if (isApiError(e) && (e.code === 'ISSUE_EXISTS' || e.code === 'HOLD_EXISTS')) {
      const id = (e.details?.issueId as string | undefined) ?? null;
      toast.warning(e.message, id ? { action: { label: 'Open issue', onAction: () => navigate(`/jobs/${jobId}/audit/${id}`) } } : undefined);
    } else toast.error(isApiError(e) ? e.message : 'The request could not be sent. Try again.');
    setSubmitCount((n) => n + 1);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found = localErrors();
    setErrors(found);
    setSubmitCount((n) => n + 1);
    if (Object.keys(found).length) return;
    try {
      if (mode === 'escalate') {
        const s = state!;
        const res = await create.mutateAsync({ kind: 'compliance_hold', taskId: task!.taskId, slots: s.slots, reasonCode: s.reasonCode, details: s.text.trim() });
        toast.success(`${res.issueNumber} holds this task for compliance review.`);
        navigate(`/jobs/${jobId}/audit/${res.issueId}`);
        return;
      }
      const res = data!.draft
        ? await update.mutateAsync({ issueId: data!.draft.issueId, ...withoutTask(body()), send: true, expectedVersion: data!.draft.rowVersion })
        : await create.mutateAsync({ ...body(), send: true });
      toast.success(`${res.issueNumber} sent to ${assignee?.name ?? 'the assignee'}.`);
      navigate(`/jobs/${jobId}/audit/${res.issueId}`);
    } catch (e) {
      fail(e);
    }
  };

  const saveDraft = useCallback(
    async (auto = false) => {
      if (!data || !task || !state) return;
      try {
        dirty.current = false;
        const b = withoutTask(body());
        if (data.draft) await update.mutateAsync({ issueId: data.draft.issueId, ...b, expectedVersion: data.draft.rowVersion });
        else await create.mutateAsync({ ...b, taskId: task.taskId, send: false });
        setSavedAt(new Intl.DateTimeFormat('en-AU', { timeZone: data.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()));
        if (!auto) toast.success('Draft saved.');
        await form.refetch();
      } catch (e) {
        dirty.current = true;
        if (!auto) fail(e);
      }
    },
    // body() reads the current state and data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, task, state],
  );

  // C15: autosave the unsent request every 10 s while it has unsaved edits (return mode, reason chosen).
  const canAutosave = mode === 'return' && Boolean(task && state?.reasonCode) && !data?.locked && canReturn;
  useEffect(() => {
    if (!canAutosave) return;
    const timer = window.setInterval(() => {
      if (dirty.current && !create.isPending && !update.isPending) void saveDraft(true);
    }, AUTOSAVE_MS);
    return () => window.clearInterval(timer);
  }, [canAutosave, saveDraft, create.isPending, update.isPending]);

  const discardDraft = async () => {
    if (!data?.draft) return;
    try {
      await discard.mutateAsync(data.draft.issueId);
      toast.success('Draft discarded.');
      void form.refetch();
    } catch (e) {
      fail(e);
    }
  };

  const toggleSlot = (id: string) => edit({ slots: state!.slots.includes(id) ? state!.slots.filter((x) => x !== id) : [...state!.slots, id] });
  const toggleChannel = (c: NotifyChannel) => edit({ channels: state!.channels.includes(c) ? state!.channels.filter((x) => x !== c) : [...state!.channels, c] });
  const hasGaps = Boolean(data?.tasks.some((t) => t.acceptedQuantity < t.requiredQuantity));
  const noGaps = Boolean(data && !taskId && !params.get('returnIssueId') && !hasGaps);
  const acceptedCount = task ? task.slots.filter((x) => x.state === 'accepted').length : 0;
  const requestedLabels = task && state ? task.slots.filter((x) => state.slots.includes(x.slotId)).map((x) => x.label) : [];
  const cancelHref = `/jobs/${jobId}/requirements`;
  const busy = create.isPending || update.isPending;
  const labels = { taskId: 'Task', slots: 'Items', reasonCode: 'Reason', instructions: 'Instructions', details: 'What happened', assigneeUserId: 'Assign to', dueAt: 'Due date and time' };
  const preview = useAssetPreview(jobId, task?.contextAssetId ?? null);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="stack gap-4">
        {canReturn ? (
          <Panel title={mode === 'escalate' ? 'Escalate to compliance' : 'Request a correction'} description={mode === 'escalate' ? 'Hold the task when the original record cannot be produced. Approval stays blocked until it is assessed.' : 'Return named items to the person who fixes them. Accepted work is kept.'}>
            {form.isError ? (
              <ErrorState error={form.error} thing="the correction form" onRetry={() => void form.refetch()} retrying={form.isFetching} />
            ) : !data || !state ? (
              <SkeletonText lines={8} />
            ) : data.locked ? (
              <Alert tone="n" icon={Lock} title="This job is locked">
                {data.lockedReason ?? 'Approved jobs cannot be returned.'}
              </Alert>
            ) : noGaps ? (
              <Alert tone="g" icon={CircleCheck} title="No open gaps">
                All required items are received. Use Flag issue on a photo to return a specific item.
              </Alert>
            ) : (
              <form className="stack gap-4" onSubmit={submit} noValidate>
                <FormErrorSummary errors={errors} submitCount={submitCount} labels={labels} />
                <RadioGroup
                  name="mode"
                  label="Action"
                  variant="inline"
                  value={mode}
                  onValueChange={(v) => setParam({ mode: v === 'escalate' ? 'escalate' : null, reason: null })}
                  options={[
                    { value: 'return', label: 'Return for correction' },
                    { value: 'escalate', label: 'Escalate to compliance' },
                  ]}
                />
                <Field label="Task" name="taskId" required error={errors.taskId?.[0]}>
                  <Select
                    value={task?.taskId ?? ''}
                    placeholder="Choose a task"
                    onChange={(e) => setParam({ taskId: e.target.value || null, slots: null, attemptId: null, assetId: null })}
                    options={data.tasks.map((t) => ({ value: t.taskId, label: `${t.stageLabel} • ${t.label} (${t.acceptedQuantity} / ${t.requiredQuantity})` }))}
                  />
                </Field>
                {task && mode === 'return' ? (
                  <Alert tone="r" icon={AlertTriangle} title={`${task.label} • ${task.acceptedQuantity} of ${task.requiredQuantity}`} live="off">
                    {`${acceptedCount ? `Preserve the ${plural(acceptedCount, 'accepted record')}. ` : ''}${requestedLabels.length ? `Only ${requestedLabels.join(', ')} ${requestedLabels.length === 1 ? 'requires' : 'require'} action.` : 'Choose the items that need action, or leave blank for the whole task.'}`}
                  </Alert>
                ) : null}
                {task?.stagePassed && task.timeSensitive ? (
                  <Alert tone="r" icon={AlertTriangle} title="Do not recreate a past stage">
                    The original installation stage has passed. Retakes and backdating are blocked. Escalate to compliance if the original is not available.
                  </Alert>
                ) : null}
                {data.openIssues.length ? (
                  <Alert tone="b" title="Open issues on this task">
                    {data.openIssues.map((i, n) => (
                      <span key={i.issueId}>
                        {n ? ', ' : ''}
                        <Link to={`/jobs/${jobId}/audit/${i.issueId}`}>{i.issueNumber}</Link>
                      </span>
                    ))}
                  </Alert>
                ) : null}
                {task && task.slots.length > 1 ? (
                  <fieldset className="stack gap-2">
                    <legend className="field-label">Items (leave blank for the whole task)</legend>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {task.slots.map((s) => (
                        <Checkbox
                          key={s.slotId}
                          label={s.label}
                          description={s.state === 'accepted' ? 'Accepted – kept' : s.state.replace(/_/g, ' ')}
                          checked={state.slots.includes(s.slotId)}
                          disabled={s.state === 'accepted' || s.state === 'not_required'}
                          onChange={() => toggleSlot(s.slotId)}
                        />
                      ))}
                    </div>
                    {errors.slots ? <p className="field-error">{errors.slots[0]}</p> : null}
                  </fieldset>
                ) : null}
                <Field label="Reason" name="reasonCode" required error={errors.reasonCode?.[0]}>
                  <Select value={state.reasonCode} placeholder="Choose a reason" onChange={(e) => edit({ reasonCode: e.target.value })} options={reasons.map((r) => ({ value: r.code, label: r.label }))} />
                </Field>
                <Field
                  label={mode === 'escalate' ? 'What happened' : 'Instructions'}
                  name={mode === 'escalate' ? 'details' : 'instructions'}
                  required
                  hint={mode === 'escalate' ? 'Shown to the compliance assessor.' : 'Shown to the assignee in the field app.'}
                  error={(errors.instructions ?? errors.details)?.[0]}
                >
                  <Textarea
                    rows={4}
                    maxLength={mode === 'escalate' ? 500 : 1000}
                    showCount
                    placeholder="Describe missing evidence or discrepancy"
                    value={state.text}
                    onChange={(e) => edit({ text: e.target.value })}
                  />
                </Field>
                {mode === 'return' ? (
                  <>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="Assign to" name="assigneeUserId" required error={errors.assigneeUserId?.[0]}>
                        <Select
                          value={state.assigneeUserId}
                          placeholder="Choose a team member"
                          onChange={(e) => edit({ assigneeUserId: e.target.value })}
                          options={data.assignees.map((a) => ({ value: a.userId, label: a.roleLabel ? `${a.name} • ${a.roleLabel}` : a.name }))}
                        />
                      </Field>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="Due date" name="dueAt" required hint="DD/MM/YYYY" error={errors.dueAt?.[0]}>
                        <DateInput value={state.dueDate} min={toZonedInput(new Date().toISOString(), data.timezone).slice(0, 10)} onChange={(v) => edit({ dueDate: v })} />
                      </Field>
                      <Field label={`Due time (${data.timezoneAbbreviation})`} name="dueTime" required hint="HH:mm, 24-hour">
                        <TextInput type="time" step={60} value={state.dueTime} onChange={(e) => edit({ dueTime: e.target.value })} />
                      </Field>
                    </div>
                    <fieldset className="stack gap-2">
                      <legend className="field-label">Notify</legend>
                      <div className="row flex-wrap gap-4">
                        <Checkbox label={CHANNEL_LABELS.in_app} checked disabled description="Always sent" />
                        <Checkbox label={CHANNEL_LABELS.email} checked={state.channels.includes('email')} disabled={!assignee?.hasEmail} onChange={() => toggleChannel('email')} />
                        <Checkbox
                          label={CHANNEL_LABELS.sms}
                          checked={state.channels.includes('sms')}
                          disabled={!assignee?.hasVerifiedMobile}
                          description={assignee && !assignee.hasVerifiedMobile ? 'No verified mobile' : undefined}
                          onChange={() => toggleChannel('sms')}
                        />
                      </div>
                    </fieldset>
                    <Alert tone="y" icon={Clock3} title="Stage evidence is protected" live="off">
                      Never restage a past installation photo. Escalate missing historical proof to compliance.
                    </Alert>
                  </>
                ) : null}
                <div className="row flex-wrap items-center justify-end gap-2">
                  {mode === 'return' && savedAt ? (
                    <small className="mr-auto text-muted" role="status">
                      {`Draft saved at ${savedAt}`}
                    </small>
                  ) : null}
                  <ButtonLink to={cancelHref} icon={ArrowLeft}>
                    Cancel
                  </ButtonLink>
                  {mode === 'return' && data.draft ? (
                    <Button variant="link" icon={Trash2} onClick={() => void discardDraft()} pending={discard.isPending}>
                      Discard draft
                    </Button>
                  ) : null}
                  {mode === 'return' ? (
                    <Button onClick={() => void saveDraft()} disabled={!task || !state.reasonCode || busy}>
                      Save draft
                    </Button>
                  ) : null}
                  <Button type="submit" variant={mode === 'escalate' ? 'danger' : 'primary'} icon={mode === 'escalate' ? ShieldAlert : Send} pending={busy} disabled={!data.tasks.length}>
                    {mode === 'escalate' ? 'Escalate to compliance' : 'Flag for correction'}
                  </Button>
                </div>
              </form>
            )}
          </Panel>
        ) : null}
        {data?.activity.length && task ? (
          <Panel title="Task activity">
            <Timeline
              label={`Activity for ${task.label}`}
              items={data.activity.map((a, i) => ({ id: String(i), icon: TONE_ICON[a.tone], tone: a.tone, title: a.label, description: a.actorName ?? undefined, time: a.atLocal ?? undefined }))}
            />
          </Panel>
        ) : null}
      </div>
      <div className="stack gap-4">
        {task?.contextAssetId ? (
          <Panel title="Evidence" description={task.label}>
            <div className="stack gap-2">
              <Photo src={preview.data?.url ?? null} alt={`Latest evidence for ${task.label}`} height={180} unavailableText={preview.isError ? 'Photo unavailable' : 'Preview being prepared'} />
              <ButtonLink to={`/jobs/${jobId}/photos/${task.contextAssetId}`} variant="link">
                Open evidence
              </ButtonLink>
            </div>
          </Panel>
        ) : null}
        <ApprovalPanel jobId={jobId} />
      <Panel title="Issues" description="Corrections and compliance holds on this job." flush>
        {issues.isError ? (
          <ErrorState error={issues.error} thing="issues" onRetry={() => void issues.refetch()} retrying={issues.isFetching} />
        ) : !issues.data ? (
          <div className="p-4">
            <SkeletonText lines={4} />
          </div>
        ) : !issues.data.items.length ? (
          <EmptyState icon={Flag} title="No issues raised" description="Requests you send appear here." compact />
        ) : (
          <ul className="stack divide-y" aria-label="Job issues">
            {issues.data.items.map((i) => (
              <li key={i.issueId} className="stack gap-1 p-4">
                <div className="row items-center justify-between gap-2">
                  <Link to={`/jobs/${jobId}/audit/${i.issueId}`} className="num font-semibold">
                    {i.issueNumber}
                  </Link>
                  <StatusPill domain="issue" value={i.displayStatus} />
                </div>
                <span>{i.targetLabel ?? i.taskLabel ?? i.reasonLabel}</span>
                <span className="text-caption text-muted">
                  {i.reasonLabel}
                  {i.assignee ? ` • ${i.assignee.name}` : ''}
                  {i.dueLocal ? ` • Due ${i.dueLocal}` : ''}
                  {i.overdue ? ' • Overdue' : ''}
                </span>
                <div className="row gap-2">
                  {i.displayStatus === 'resubmitted' ? (
                    <ButtonLink to={`/jobs/${jobId}/audit/${i.issueId}/review`} variant="link">
                      Review resubmission
                    </ButtonLink>
                  ) : null}
                  {i.kind === 'correction' ? (
                    <Button variant="link" icon={Smartphone} onClick={() => setPreviewId(i.issueId)}>
                      View mobile request
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      </div>
      <FieldPreviewModal jobId={jobId} issueId={previewId} onClose={() => setPreviewId(null)} />
    </div>
  );
}
