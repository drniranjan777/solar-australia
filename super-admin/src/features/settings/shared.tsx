import { CheckCircle2, CircleDashed, CircleOff, Clock3, FileEdit, RotateCcw, Send, Undo2, XCircle, type LucideIcon } from 'lucide-react';
import type { PermissionCode } from '@solara/api-client';
import { LinkTabs, Pill, type Tone } from '@solara/ui';

export const READINESS_MANAGE: PermissionCode = 'platform.readiness.manage';

/** Sub-navigation of S21 (settings, release readiness register, terms of use, declaration wording). */
export function SettingsTabs() {
  return (
    <LinkTabs
      label="Settings sections"
      items={[
        { to: '/settings', label: 'Platform settings' },
        { to: '/settings/readiness', label: 'Release readiness', end: false },
        { to: '/settings/terms', label: 'Terms of use', end: false },
        { to: '/settings/declarations', label: 'Declaration wording', end: false },
      ]}
    />
  );
}

const STATUS: Record<string, { tone: Tone; icon: LucideIcon; label: string }> = {
  draft: { tone: 'y', icon: FileEdit, label: 'Draft' },
  pending_approval: { tone: 'b', icon: Clock3, label: 'Awaiting approval' },
  in_review: { tone: 'b', icon: Clock3, label: 'In review' },
  approved: { tone: 'g', icon: CheckCircle2, label: 'Approved' },
  published: { tone: 'g', icon: CheckCircle2, label: 'Published' },
  returned: { tone: 'y', icon: Undo2, label: 'Returned' },
  withdrawn: { tone: 'n', icon: RotateCcw, label: 'Withdrawn' },
  revoked: { tone: 'r', icon: XCircle, label: 'Revoked' },
  superseded: { tone: 'n', icon: CircleDashed, label: 'Superseded' },
  retired: { tone: 'n', icon: CircleOff, label: 'Retired' },
  submitted: { tone: 'b', icon: Send, label: 'Submitted' },
};

/** Status pill for readiness items, terms versions and declaration wording (icon + text). */
export function StatePill({ status, label }: { status: string; label?: string }) {
  const s = STATUS[status] ?? { tone: 'n' as Tone, icon: CircleDashed, label: status };
  return (
    <Pill tone={s.tone} icon={s.icon}>
      {label ?? s.label}
    </Pill>
  );
}

/** Map API field errors to the first message per field. */
export function firstErrors(fieldErrors: Record<string, string[]>): Record<string, string> {
  return Object.fromEntries(Object.entries(fieldErrors).map(([k, v]) => [k, v[0] ?? '']));
}
