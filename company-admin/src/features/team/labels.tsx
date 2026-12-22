import { CircleAlert, CircleCheck, Clock3, Mail, MailX, Minus, ShieldQuestion } from 'lucide-react';
import { Pill, formatDate, type Tone } from '@solara/ui';
import type { CredentialDisplayStatus, CredentialScope, CredentialType, LoginAccess, MemberCredentialStatus, TeamMemberItem } from './api';

export const ACCESS_LABELS: Record<LoginAccess, string> = { web: 'Web', mobile: 'Mobile', web_mobile: 'Web and mobile' };

/** C25 "Login access" options. */
export const LOGIN_ACCESS_OPTIONS: Array<{ value: LoginAccess; label: string }> = [
  { value: 'mobile', label: 'Mobile app' },
  { value: 'web', label: 'Web portal' },
  { value: 'web_mobile', label: 'Web and mobile' },
];

export const CREDENTIAL_TYPE_LABELS: Record<CredentialType, string> = {
  cec_installer: 'SAA installer accreditation',
  cec_designer: 'SAA designer accreditation',
  electrical_licence: 'Electrical licence',
  working_at_heights: 'Working at heights',
  white_card: 'White card',
  other: 'Other credential',
};

export const SCOPE_OPTIONS: Array<{ value: CredentialScope; label: string }> = [
  { value: 'pv', label: 'PV' },
  { value: 'battery', label: 'Battery' },
  { value: 'pv_battery', label: 'PV and battery' },
];

export const AU_STATE_OPTIONS = ['ACT', 'NSW', 'NT', 'QLD', 'SA', 'TAS', 'VIC', 'WA'].map((s) => ({ value: s, label: s }));

export const CREDENTIAL_FILTER_OPTIONS: Array<{ value: '' | MemberCredentialStatus; label: string }> = [
  { value: '', label: 'Any' },
  { value: 'verified', label: 'Verified' },
  { value: 'expiring', label: 'Expiring' },
  { value: 'expired', label: 'Expired' },
  { value: 'pending', label: 'Pending verification' },
  { value: 'missing', label: 'Missing' },
  { value: 'not_applicable', label: 'Not applicable' },
];

export const ACCESS_FILTER_OPTIONS: Array<{ value: '' | LoginAccess; label: string }> = [
  { value: '', label: 'Any access' },
  { value: 'mobile', label: 'Mobile' },
  { value: 'web', label: 'Web' },
  { value: 'web_mobile', label: 'Web and mobile' },
];

/** C24 status pill, by precedence (icon + text, BRD p13). */
export function MemberStatusPill({ member, timeZone }: { member: Pick<TeamMemberItem, 'displayStatus' | 'invitedAt'>; timeZone: string }) {
  switch (member.displayStatus) {
    case 'suspended':
      return <Pill tone="n" icon={Minus}>Suspended</Pill>;
    case 'invited':
      return (
        <span className="inline-flex flex-col items-start gap-0.5">
          <Pill tone="b" icon={Mail}>Invited</Pill>
          {member.invitedAt ? <small>Invited {formatDate(member.invitedAt, { timeZone, year: false })}</small> : null}
        </span>
      );
    case 'invitation_failed':
      return <Pill tone="r" icon={MailX}>Invitation failed</Pill>;
    case 'invitation_expired':
      return <Pill tone="y" icon={MailX}>Invitation expired</Pill>;
    case 'credential_expired':
      return <Pill tone="r" icon={CircleAlert}>Expired</Pill>;
    case 'credential_expiring':
      return <Pill tone="y" icon={Clock3}>Expiring</Pill>;
    default:
      return <Pill tone="g" icon={CircleCheck}>Active</Pill>;
  }
}

const CREDENTIAL_PILLS: Record<CredentialDisplayStatus, { tone: Tone; label: string; icon: typeof CircleCheck }> = {
  verified: { tone: 'g', label: 'Verified', icon: CircleCheck },
  expiring: { tone: 'y', label: 'Expiring', icon: Clock3 },
  expired: { tone: 'r', label: 'Expired', icon: CircleAlert },
  pending: { tone: 'y', label: 'Pending verification', icon: ShieldQuestion },
  rejected: { tone: 'r', label: 'Rejected', icon: CircleAlert },
  revoked: { tone: 'n', label: 'Revoked', icon: Minus },
};

export function CredentialPill({ status }: { status: CredentialDisplayStatus }) {
  const spec = CREDENTIAL_PILLS[status];
  return (
    <Pill tone={spec.tone} icon={spec.icon}>
      {spec.label}
    </Pill>
  );
}

/** C24 "Credential expiry" cell. */
export function CredentialExpiry({ member }: { member: Pick<TeamMemberItem, 'credentialStatus' | 'credentialExpiresOn'> }) {
  if (member.credentialStatus === 'not_applicable') return <span className="muted">Not applicable</span>;
  if (member.credentialStatus === 'missing') return <b className="text-[var(--r)]">Missing</b>;
  if (!member.credentialExpiresOn) return <span>Pending verification</span>;
  const text = formatDay(member.credentialExpiresOn);
  if (member.credentialStatus === 'expired') return <b className="text-[var(--r)]">{text}</b>;
  return <span>{text}</span>;
}

/** "15 Dec 2026" for a date-only value (no time-zone shift). */
export function formatDay(isoDate: string): string {
  return formatDate(isoDate);
}
