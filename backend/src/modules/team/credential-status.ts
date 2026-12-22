/*
 * Credential states shown on C24, C25 and in the expiry sweep (BRD p4, p7; T04). Pure functions over
 * date-only values (YYYY-MM-DD in the company time zone), unit-tested in credential-status.spec.ts.
 * A credential is valid through its expiry date: it is expired from the next day on, and "expiring"
 * while the expiry falls within the warning window (team.credentialExpiringSoonDays or the company's
 * credentialExpiryWarningDays).
 */
import type { CredentialStatus, CredentialType } from '../../database/schema';

export type CredentialDisplayStatus = 'verified' | 'expiring' | 'expired' | 'pending' | 'rejected' | 'revoked';
export type MemberCredentialStatus = 'verified' | 'expiring' | 'expired' | 'pending' | 'missing' | 'not_applicable';
export type MemberDisplayStatus = 'suspended' | 'invited' | 'invitation_failed' | 'invitation_expired' | 'credential_expired' | 'credential_expiring' | 'active';

export interface CredentialLike {
  type: CredentialType;
  status: CredentialStatus;
  expiresOn: string | null;
}

/** Adds whole days to a YYYY-MM-DD date. */
export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function credentialDisplayStatus(c: Pick<CredentialLike, 'status' | 'expiresOn'>, today: string, warningDays: number): CredentialDisplayStatus {
  if (c.status === 'revoked' || c.status === 'rejected' || c.status === 'pending') return c.status;
  if (c.status === 'expired') return 'expired';
  if (c.expiresOn && c.expiresOn < today) return 'expired';
  if (c.expiresOn && c.expiresOn <= addDays(today, warningDays)) return 'expiring';
  return 'verified';
}

const RANK: Record<MemberCredentialStatus, number> = { missing: 5, expired: 4, pending: 3, expiring: 2, verified: 1, not_applicable: 0 };

/**
 * The member's credential summary across the credential types their roles require: the worst state
 * (missing > expired > pending > expiring > verified) and the earliest expiry of the credentials used.
 * Revoked and rejected credentials never count.
 */
export function memberCredentialSummary(
  requiredTypes: CredentialType[],
  credentials: CredentialLike[],
  today: string,
  warningDays: number,
): { status: MemberCredentialStatus; expiresOn: string | null } {
  if (!requiredTypes.length) return { status: 'not_applicable', expiresOn: null };
  let worst: MemberCredentialStatus = 'verified';
  let earliest: string | null = null;
  for (const type of requiredTypes) {
    const usable = credentials.filter((c) => c.type === type && c.status !== 'revoked' && c.status !== 'rejected');
    const states = usable.map((c) => ({ c, s: credentialDisplayStatus(c, today, warningDays) }));
    const best =
      pick(states, 'verified') ?? pick(states, 'expiring') ?? pick(states, 'pending') ?? pick(states, 'expired');
    const status: MemberCredentialStatus = best ? (best.s as MemberCredentialStatus) : 'missing';
    if (RANK[status] > RANK[worst]) worst = status;
    const expiry = best?.c.expiresOn ?? null;
    if (expiry && (best!.s === 'verified' || best!.s === 'expiring' || best!.s === 'expired') && (!earliest || expiry < earliest)) earliest = expiry;
  }
  return { status: worst, expiresOn: earliest };
}

/** The credential of a given state with the latest expiry. */
function pick(states: Array<{ c: CredentialLike; s: CredentialDisplayStatus }>, wanted: CredentialDisplayStatus) {
  return states.filter((x) => x.s === wanted).sort((a, b) => (b.c.expiresOn ?? '').localeCompare(a.c.expiresOn ?? ''))[0];
}

/** C24 status pill by precedence: suspended, invited, credential expired, credential expiring, active. */
export function memberDisplayStatus(
  membershipStatus: string,
  invitationStatus: string | null,
  credential: MemberCredentialStatus,
): MemberDisplayStatus {
  if (membershipStatus === 'suspended') return 'suspended';
  if (membershipStatus === 'invited') {
    if (invitationStatus === 'bounced') return 'invitation_failed';
    if (invitationStatus === 'expired' || invitationStatus === 'revoked' || invitationStatus === 'locked') return 'invitation_expired';
    return 'invited';
  }
  if (credential === 'expired') return 'credential_expired';
  if (credential === 'expiring') return 'credential_expiring';
  return 'active';
}

export function loginAccessOf(webAccess: boolean, appAccess: boolean): 'web' | 'mobile' | 'web_mobile' {
  return webAccess && appAccess ? 'web_mobile' : webAccess ? 'web' : 'mobile';
}

export function channelsOf(loginAccess: 'web' | 'mobile' | 'web_mobile'): { webAccess: boolean; appAccess: boolean } {
  return { webAccess: loginAccess !== 'mobile', appAccess: loginAccess !== 'web' };
}

export function initialsOf(firstName: string, lastName: string): string {
  return `${firstName.trim().charAt(0)}${lastName.trim().charAt(0)}`.toUpperCase();
}
