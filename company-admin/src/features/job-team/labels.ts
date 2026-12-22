import type { Tone } from '@solara/ui';
import type { AvailabilityView, JobRole, RequirementState } from './api';

export const JOB_ROLE_LABELS: Record<JobRole, string> = { installer: 'Installer', technician: 'Technician', designer: 'Designer', electrician: 'Electrician', field_lead: 'Field lead' };
export const JOB_ROLE_PLURALS: Record<JobRole, string> = { installer: 'Installers', technician: 'Technicians', designer: 'Designers', electrician: 'Electricians', field_lead: 'Field leads' };
/** Roles offered for selection (backend OFFERED_JOB_ROLES): field_lead is shown when returned but never chosen. */
const OFFERED_JOB_ROLES: JobRole[] = ['installer', 'technician', 'designer', 'electrician'];
export const JOB_ROLE_OPTIONS = OFFERED_JOB_ROLES.map((value) => ({ value, label: JOB_ROLE_LABELS[value] }));

/** Why a member cannot take a group, e.g. "Designers can’t take panel and inverter labels". */
export function ineligibleText(role: JobRole, groupLabel: string): string {
  return `${JOB_ROLE_PLURALS[role]} can’t take ${groupLabel.toLowerCase()}`;
}

/** Short availability text under a team member's name (C07). */
export function availabilityNote(a: AvailabilityView, formatRange: (start: string, end: string) => string): string | null {
  if (a.status === 'booked') return a.conflicts.map((c) => `Also booked ${formatRange(c.startsAt, c.endsAt)} on ${c.jobNumber}`).join('; ');
  if (a.status === 'leave') return a.note ?? 'On leave';
  if (a.status === 'unavailable') return a.note ?? 'Not working at this time';
  return null;
}

export const REQUIREMENT_TONES: Record<RequirementState, Tone> = { complete: 'g', attention: 'r', in_progress: 'b', on_hold: 'y', not_required: 'n', not_started: 'n' };
export const REQUIREMENT_LABELS: Record<RequirementState, string> = {
  complete: 'Complete',
  attention: 'Needs attention',
  in_progress: 'In progress',
  on_hold: 'On hold',
  not_required: 'Not required',
  not_started: 'Not started',
};

export const SLOT_STATE: Record<string, { tone: Tone; label: string }> = {
  complete: { tone: 'g', label: 'Complete' },
  received: { tone: 'b', label: 'Received' },
  missing: { tone: 'r', label: 'Missing' },
  flagged: { tone: 'r', label: 'Flagged' },
  duplicate: { tone: 'r', label: 'Duplicate' },
  resubmitted: { tone: 'b', label: 'Resubmitted' },
  not_required: { tone: 'n', label: 'Not required' },
};

export const HISTORY_TONES: Record<string, Tone> = { sent: 'g', reassigned: 'b', saved: 'n', removed: 'n' };
export const HISTORY_LABELS: Record<string, string> = { sent: 'Sent', reassigned: 'Reassigned', saved: 'Saved', removed: 'Removed' };
