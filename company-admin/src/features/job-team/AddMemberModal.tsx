import { useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { Alert, Avatar, Button, EmptyState, Field, Modal, SearchInput, Select, SkeletonText, StatusPill } from '@solara/ui';
import { useTeamCandidates, type JobRole, type TeamCandidate } from './api';
import { JOB_ROLE_LABELS, JOB_ROLE_OPTIONS } from './labels';

export interface AddMemberModalProps {
  jobId: string;
  open: boolean;
  onClose: () => void;
  onAdd: (candidate: TeamCandidate, jobRole: JobRole) => void;
  /** Members already on the plan with the role they hold. */
  taken: ReadonlyArray<{ memberId: string; jobRole: JobRole }>;
}

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** C07 "Add team member": search people who can take a job role, with this job's credential check and availability. */
export function AddMemberModal({ jobId, open, onClose, onAdd, taken }: AddMemberModalProps) {
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [chosen, setChosen] = useState<TeamCandidate | null>(null);
  const [jobRole, setJobRole] = useState<JobRole | ''>('');
  const debounced = useDebounced(q);
  const candidates = useTeamCandidates(jobId, debounced, roleFilter, open);

  useEffect(() => {
    if (!open) {
      setChosen(null);
      setJobRole('');
      setQ('');
      setRoleFilter('');
    }
  }, [open]);

  const choose = (c: TeamCandidate) => {
    setChosen(c);
    setJobRole(roleFilter && c.jobRoles.includes(roleFilter as JobRole) ? (roleFilter as JobRole) : c.defaultJobRole);
  };
  const duplicate = chosen && jobRole ? taken.some((t) => t.memberId === chosen.memberId && t.jobRole === jobRole) : false;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add team member"
      description="Credentials are checked against this job’s type, site and installation date."
      size="lg"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={UserPlus} disabled={!chosen || !jobRole || duplicate} onClick={() => chosen && jobRole && onAdd(chosen, jobRole)}>
            Add to job
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
          <Field label="Name or email">
            <SearchInput value={q} onChange={setQ} placeholder="Search team members" />
          </Field>
          <Field label="Role">
            <Select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} options={[{ value: '', label: 'All roles' }, ...JOB_ROLE_OPTIONS]} />
          </Field>
        </div>
        {candidates.isPending ? (
          <SkeletonText lines={5} />
        ) : candidates.isError ? (
          <Alert tone="r">Team members couldn’t be loaded. Try again.</Alert>
        ) : candidates.data.items.length === 0 ? (
          <EmptyState compact title="No matching team members" description="Field and sign-off roles are set on each member’s record." />
        ) : (
          <ul className="stack gap-0" aria-label="Team members">
            {candidates.data.items.map((c) => {
              const selected = chosen?.memberId === c.memberId;
              return (
                <li key={c.memberId}>
                  <button
                    type="button"
                    className={`between w-full gap-3 border-b border-border px-2 py-2 text-left ${selected ? 'bg-soft-green' : ''}`}
                    aria-pressed={selected}
                    onClick={() => choose(c)}
                  >
                    <span className="row gap-3">
                      <Avatar name={c.name} />
                      <span className="stack gap-0.5">
                        <b>{c.name}</b>
                        <span className="text-caption text-muted">
                          {c.jobRoles.map((r) => JOB_ROLE_LABELS[r]).join(', ')} • {c.availabilityText}
                          {c.onJob ? ' • On this job' : ''}
                        </span>
                        {c.credentialCheck.reason ? <span className="text-caption text-danger">{c.credentialCheck.reason}</span> : null}
                      </span>
                    </span>
                    <StatusPill domain="credentialCheck" value={c.credentialCheck.status} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {chosen ? (
          <Field label="Job role" required error={duplicate ? `${chosen.name} is already on this job as ${JOB_ROLE_LABELS[jobRole as JobRole].toLowerCase()}.` : undefined}>
            <Select value={jobRole} onChange={(e) => setJobRole(e.target.value as JobRole)} options={chosen.jobRoles.map((r) => ({ value: r, label: JOB_ROLE_LABELS[r] }))} />
          </Field>
        ) : null}
      </div>
    </Modal>
  );
}
