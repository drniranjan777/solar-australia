import { useState } from 'react';
import { Alert, Drawer, Field, formatDateTime, Pill, Select, SkeletonText, TONE_ICONS } from '@solara/ui';
import { useFieldPreview } from './api';
import { JOB_ROLE_LABELS, REQUIREMENT_LABELS, REQUIREMENT_TONES } from './labels';

/** C12 "Field view": read-only checklist of what an assigned person sees in the field app. */
export function FieldPreviewDrawer({ jobId, open, onClose }: { jobId: string; open: boolean; onClose: () => void }) {
  const [userId, setUserId] = useState('');
  const preview = useFieldPreview(jobId, userId, open);
  const data = preview.data;
  return (
    <Drawer open={open} onClose={onClose} title="Field view" description="Read-only preview of what this person sees in the field app." width={480}>
      {preview.isPending ? (
        <SkeletonText lines={8} />
      ) : preview.isError ? (
        <Alert tone="r">The field view couldn’t be loaded. Try again.</Alert>
      ) : (
        <div className="stack">
          <Field label="View as">
            <Select
              value={data!.viewAs?.memberId ?? ''}
              onChange={(e) => setUserId(e.target.value)}
              options={data!.people.map((p) => ({ value: p.memberId, label: `${p.name} (${JOB_ROLE_LABELS[p.jobRole]})` }))}
            />
          </Field>
          {data!.stages.length === 0 ? <p className="text-muted">Nothing is assigned to this person.</p> : null}
          {data!.stages.map((s) => (
            <section key={s.stage} className="stack gap-1" aria-label={s.label}>
              <h3 className="text-caption font-bold uppercase text-muted">{s.label}</h3>
              <ul className="stack gap-0">
                {s.tasks.map((t) => {
                  const tone = REQUIREMENT_TONES[t.state];
                  return (
                    <li key={t.taskId} className="between gap-2 border-b border-border py-2">
                      <span className="stack gap-0.5">
                        <span>{t.label}</span>
                        <span className="text-caption text-muted">
                          {t.state === 'not_required' ? (t.notRequiredReason ?? 'Not required') : `${t.received} / ${t.required}${t.dueAt ? ` • Due ${formatDateTime(t.dueAt, data!.timezone)}` : ''}`}
                        </span>
                      </span>
                      <Pill tone={tone} icon={TONE_ICONS[tone]}>
                        {REQUIREMENT_LABELS[t.state]}
                      </Pill>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Drawer>
  );
}
