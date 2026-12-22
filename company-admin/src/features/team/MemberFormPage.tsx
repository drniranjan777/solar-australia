import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, ArrowRight, Briefcase, CircleAlert, CircleCheck, Info, Minus, Save } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import { isStepUpCancelled } from '@solara/web-auth';
import {
  Alert,
  Button,
  Checkbox,
  ErrorState,
  Field,
  Item,
  Mark,
  NotFoundState,
  Page,
  PageHeading,
  Panel,
  Pill,
  Select,
  SkeletonText,
  TextInput,
  formatAuMobile,
  formatDate,
  useToast,
} from '@solara/ui';
import {
  newIdempotencyKey,
  useEffectivePermissions,
  useInviteOptions,
  useTeamActions,
  useTeamMember,
  type CredentialType,
  type InviteOptionsResponse,
  type LoginAccess,
  type TeamMemberDetail,
} from './api';
import { CredentialFields, emptyCredential, toCredentialInput, validateCredential, type CredentialDraft, type CredentialErrors } from './CredentialFields';
import { CREDENTIAL_TYPE_LABELS, LOGIN_ACCESS_OPTIONS } from './labels';
import { MemberActions, MemberCredentials } from './MemberActions';
import { useUnsavedChangesGuard } from './unsavedChanges';

const NAME = /^[\p{L}][\p{L} '’-]*$/u;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Details {
  firstName: string;
  lastName: string;
  email: string;
  mobile: string;
  jobTitle: string;
  roleIds: string[];
  loginAccess: LoginAccess | '';
}

type DetailErrors = Partial<Record<keyof Details | 'form', string>>;

function normaliseMobile(value: string): string | null {
  const compact = value.replace(/[\s()-]/g, '');
  if (/^04\d{8}$/.test(compact)) return `+61${compact.slice(1)}`;
  if (/^\+614\d{8}$/.test(compact)) return compact;
  if (/^614\d{8}$/.test(compact)) return `+${compact}`;
  return null;
}

function validateDetails(d: Details): DetailErrors {
  const errors: DetailErrors = {};
  for (const key of ['firstName', 'lastName'] as const) {
    const v = d[key].trim();
    if (!v) errors[key] = key === 'firstName' ? 'Enter a first name.' : 'Enter a last name.';
    else if (v.length > 60) errors[key] = 'Use 60 characters or fewer.';
    else if (!NAME.test(v)) errors[key] = 'Use letters, spaces, apostrophes and hyphens only.';
  }
  const email = d.email.trim();
  const mobile = d.mobile.trim();
  if (email && (!EMAIL.test(email) || email.length > 254)) errors.email = 'Enter a valid email address.';
  if (mobile && !normaliseMobile(mobile)) errors.mobile = 'Enter an Australian mobile number, e.g. 0412 345 678';
  if (!email && !mobile) errors.email = 'Enter an email address or mobile number.';
  if (!d.roleIds.length) errors.roleIds = 'Choose a role.';
  if (!d.loginAccess) errors.loginAccess = 'Choose the login access.';
  else if (d.loginAccess !== 'mobile' && !email) errors.email = 'Web access needs an email address.';
  if (d.jobTitle.trim().length > 80) errors.jobTitle = 'Use 80 characters or fewer.';
  return errors;
}

/** Message for an API error of the invite and save flows (C25 states). */
function errorMessage(error: unknown): string {
  if (isApiError(error, 'GRANT_EXCEEDS_OWN')) return 'You can’t grant permissions you don’t hold.';
  if (isApiError(error, 'LAST_COMPANY_ADMIN')) return 'At least one active Company Admin is required.';
  if (isApiError(error)) return error.message;
  return 'Something went wrong. Try again.';
}

/** C25 Invite a team member (`/team/invite`) and edit mode (`/team/:memberId`). */
export default function MemberFormPage() {
  const { memberId } = useParams();
  const canInvite = useCan('team.invite');
  const canManage = useCan('team.manage');
  const options = useInviteOptions(canInvite || canManage);
  const member = useTeamMember(memberId);

  if (memberId && member.isError) {
    if (isApiError(member.error, 'NOT_FOUND')) return <NotFoundState backTo="/team" backLabel="Back to team members" />;
    return (
      <Page>
        <ErrorState error={member.error} thing="team member" onRetry={() => void member.refetch()} retrying={member.isFetching} />
      </Page>
    );
  }
  if (options.isError) {
    return (
      <Page>
        <ErrorState error={options.error} thing="invitation options" onRetry={() => void options.refetch()} retrying={options.isFetching} />
      </Page>
    );
  }
  const loadingOptions = (canInvite || canManage) && options.isPending;
  if ((memberId && member.isPending) || loadingOptions) {
    return (
      <Page>
        <PageHeading title={memberId ? 'Team member' : 'Invite a team member'} />
        <Panel title="User details">
          <SkeletonText lines={8} />
        </Panel>
      </Page>
    );
  }
  return (
    <MemberForm
      key={memberId ? `${member.data!.id}:${member.data!.rowVersion}` : 'invite'}
      member={memberId ? member.data! : null}
      options={options.data ?? null}
      editable={memberId ? canManage : canInvite}
    />
  );
}

function MemberForm({ member, options, editable }: { member: TeamMemberDetail | null; options: InviteOptionsResponse | null; editable: boolean }) {
  const navigate = useNavigate();
  const [search] = useSearchParams();
  // C07/C31 open the invite with ?returnTo= so the user lands back on the job or schedule (same-origin paths only).
  const returnTo = safeReturnTo(search.get('returnTo'));
  const toast = useToast();
  const me = useMe();
  const timeZone = me.timezone ?? 'Australia/Melbourne';
  const canSeeRoles = useCan(['roles.read', 'roles.manage'], { mode: 'any' });
  const { invite, update } = useTeamActions();
  const idempotencyKey = useRef(newIdempotencyKey());
  const isEdit = !!member;
  const self = member?.isSelf ?? false;

  const initial: Details = useMemo(
    () => ({
      firstName: member?.firstName ?? '',
      lastName: member?.lastName ?? '',
      email: member?.email ?? '',
      mobile: member?.mobile ? formatAuMobile(member.mobile) : '',
      jobTitle: member?.jobTitle ?? '',
      roleIds: member?.roles.map((r) => r.id) ?? [],
      loginAccess: member?.loginAccess ?? '',
    }),
    [member],
  );
  const [details, setDetails] = useState<Details>(initial);
  const [errors, setErrors] = useState<DetailErrors>({});
  const [credentials, setCredentials] = useState<Partial<Record<CredentialType, CredentialDraft>>>({});
  const [credentialErrors, setCredentialErrors] = useState<Partial<Record<CredentialType, CredentialErrors>>>({});
  const [failure, setFailure] = useState<string | null>(null);

  const roleOptions = options?.roles ?? (member?.roles.map((r) => ({ ...r, webAccess: true, appAccess: true, requiredCredentialTypes: [], grantableByMe: false })) ?? []);
  const selectedRoles = details.roleIds.map((id) => roleOptions.find((r) => r.id === id)).filter((r): r is NonNullable<typeof r> => !!r);
  const webAllowed = selectedRoles.some((r) => r.webAccess);
  const appAllowed = selectedRoles.some((r) => r.appAccess);
  const accessOptions = LOGIN_ACCESS_OPTIONS.filter((o) => (o.value === 'web' ? webAllowed : o.value === 'mobile' ? appAllowed : webAllowed && appAllowed));
  const requiredKey = [...new Set(selectedRoles.flatMap((r) => r.requiredCredentialTypes))].sort().join(',');
  const requiredTypes = useMemo(() => (requiredKey ? (requiredKey.split(',') as CredentialType[]) : []), [requiredKey]);
  const maxRoles = options?.maxRolesPerMember ?? 1;
  const seatBlocked = !isEdit && !!options?.blockers.some((b) => b.code === 'SEAT_LIMIT');
  const restricted = !isEdit ? options?.blockers.find((b) => b.code === 'COMPANY_RESTRICTED') : undefined;
  const today = options?.today ?? new Date().toISOString().slice(0, 10);
  const accessLocked = !editable || self || member?.status === 'removed';
  const contactLocked = !editable || (isEdit && member?.status !== 'invited');

  // Keep one credential draft per required type (invite mode).
  useEffect(() => {
    if (isEdit) return;
    setCredentials((prev) => {
      const next: Partial<Record<CredentialType, CredentialDraft>> = {};
      for (const t of requiredTypes) next[t] = prev[t] ?? emptyCredential(t);
      const same = Object.keys(prev).length === requiredTypes.length && requiredTypes.every((t) => prev[t] === next[t]);
      return same ? prev : next;
    });
  }, [isEdit, requiredTypes]);

  // Login access follows the channels the chosen roles allow.
  useEffect(() => {
    if (accessLocked || !details.roleIds.length) return;
    if (details.loginAccess && accessOptions.some((o) => o.value === details.loginAccess)) return;
    const fallback = accessOptions.length === 1 ? accessOptions[0].value : '';
    if (fallback !== details.loginAccess) setDetails((d) => ({ ...d, loginAccess: fallback }));
  }, [accessLocked, accessOptions, details.loginAccess, details.roleIds.length]);

  const dirty =
    editable &&
    (JSON.stringify({ ...details, mobile: details.mobile.replace(/\s/g, '') }) !== JSON.stringify({ ...initial, mobile: initial.mobile.replace(/\s/g, '') }) ||
      Object.values(credentials).some((c) => c && (c.number || c.expiresOn || c.fileId)));
  const guard = useUnsavedChangesGuard(dirty);

  const set = (patch: Partial<Details>) => setDetails((d) => ({ ...d, ...patch }));
  const setRole = (index: number, roleId: string) =>
    setDetails((d) => {
      const ids = [...d.roleIds];
      if (roleId) ids[index] = roleId;
      else ids.splice(index, 1);
      return { ...d, roleIds: [...new Set(ids.filter(Boolean))] };
    });

  const effective = useEffectivePermissions(details.roleIds, (details.loginAccess || 'web_mobile') as LoginAccess);

  const submit = async () => {
    setFailure(null);
    const found = validateDetails(details);
    const credErrors: Partial<Record<CredentialType, CredentialErrors>> = {};
    if (!isEdit) {
      for (const t of requiredTypes) {
        const e = validateCredential(credentials[t] ?? emptyCredential(t), today);
        if (Object.keys(e).length) credErrors[t] = e;
      }
    }
    setErrors(found);
    setCredentialErrors(credErrors);
    if (Object.keys(found).length || Object.keys(credErrors).length) return;
    const email = details.email.trim().toLowerCase() || null;
    const mobile = details.mobile.trim() ? normaliseMobile(details.mobile) : null;
    try {
      if (!isEdit) {
        await invite.mutateAsync({
          firstName: details.firstName.trim(),
          lastName: details.lastName.trim(),
          email,
          mobile,
          jobTitle: details.jobTitle.trim() || null,
          roleIds: details.roleIds,
          loginAccess: details.loginAccess as LoginAccess,
          credentials: requiredTypes.map((t) => toCredentialInput(credentials[t]!)),
          idempotencyKey: idempotencyKey.current,
        });
        guard.release();
        toast.success(`Invitation sent to ${email ?? formatAuMobile(mobile)}`);
        void navigate(returnTo ?? '/team');
        return;
      }
      const body: Parameters<typeof update.mutateAsync>[0] = { memberId: member.id, rowVersion: member.rowVersion };
      if (!contactLocked && details.firstName.trim() !== member.firstName) body.firstName = details.firstName.trim();
      if (!contactLocked && details.lastName.trim() !== member.lastName) body.lastName = details.lastName.trim();
      if ((details.jobTitle.trim() || null) !== member.jobTitle) body.jobTitle = details.jobTitle.trim() || null;
      if (!contactLocked && email !== member.email) body.email = email;
      if (!contactLocked && mobile !== member.mobile) body.mobile = mobile;
      if (!accessLocked && JSON.stringify(details.roleIds) !== JSON.stringify(member.roles.map((r) => r.id))) body.roleIds = details.roleIds;
      if (!accessLocked && details.loginAccess !== member.loginAccess) body.loginAccess = details.loginAccess as LoginAccess;
      await update.mutateAsync(body);
      guard.release();
      toast.success('Changes saved');
      void navigate('/team');
    } catch (error) {
      if (isStepUpCancelled(error)) return;
      idempotencyKey.current = newIdempotencyKey();
      if (isApiError(error, 'ALREADY_MEMBER')) {
        setErrors({ email: 'This person is already a member.' });
        return;
      }
      if (isApiError(error, 'IDENTITY_CONFLICT')) {
        const field = (error.details as { field?: string } | undefined)?.field === 'mobile' ? 'mobile' : 'email';
        setErrors({ [field]: error.message });
        return;
      }
      if (isApiError(error, 'ACCESS_NOT_ALLOWED_BY_ROLES')) {
        setErrors({ loginAccess: error.message });
        return;
      }
      if (isApiError(error) && Object.keys(error.fieldErrors).length) {
        const mapped: DetailErrors = {};
        for (const [field, messages] of Object.entries(error.fieldErrors)) {
          if (field in details) mapped[field as keyof Details] = messages[0];
        }
        if (Object.keys(mapped).length) {
          setErrors(mapped);
          return;
        }
      }
      setFailure(errorMessage(error));
    }
  };

  const title = isEdit ? member.fullName : 'Invite a team member';
  const statusLabel = isEdit ? (member.status === 'invited' ? 'Invited' : member.status === 'suspended' ? 'Suspended' : 'Active') : '';
  const description = isEdit
    ? `${member.roles.map((r) => r.name).join(' + ') || 'No role'} • ${statusLabel}`
    : 'Grant a role, specify the permitted device and check credentials.';
  const activationText =
    details.loginAccess === 'web'
      ? 'The new user will receive a one-time link to set up web login.'
      : details.loginAccess === 'web_mobile'
        ? 'The new user will receive a one-time link to set up mobile and web login.'
        : 'The new user will receive a one-time link to set up mobile login.';

  return (
    <Page>
      <PageHeading title={title} description={description} actions={isEdit && editable ? <MemberActions member={member} /> : null} />
      <div className="grid items-start gap-4 lg:grid-cols-[1.52fr_1fr]">
        <Panel title="User details">
          <form
            className="stack"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {seatBlocked ? (
              <Alert tone="y" title="Seat limit reached">
                {`Your plan allows ${options?.seats.limit ?? 0} users. Remove a user or contact the platform operator.`}
              </Alert>
            ) : null}
            {restricted ? <Alert tone="y" title="Invitations paused">{restricted.message}</Alert> : null}
            {self ? (
              <Alert tone="b" icon={Info}>
                You can’t change your own roles or login access. Ask another administrator.
              </Alert>
            ) : null}
            {member?.suspensionSource === 'platform' ? (
              <Alert tone="r" title="Suspended by the platform operator">
                Contact support to restore this member’s access.
              </Alert>
            ) : null}
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="First name" name="firstName" required error={errors.firstName} hint={isEdit && contactLocked ? 'The person changes this in their own profile.' : undefined}>
                <TextInput value={details.firstName} maxLength={60} autoComplete="off" disabled={contactLocked} onChange={(e) => set({ firstName: e.target.value })} />
              </Field>
              <Field label="Last name" name="lastName" required error={errors.lastName} hint={isEdit && contactLocked ? 'The person changes this in their own profile.' : undefined}>
                <TextInput value={details.lastName} maxLength={60} autoComplete="off" disabled={contactLocked} onChange={(e) => set({ lastName: e.target.value })} />
              </Field>
              <Field label="Email" name="email" required={details.loginAccess !== 'mobile'} error={errors.email} hint={isEdit && contactLocked ? 'The person changes this in their own profile.' : undefined}>
                <TextInput type="email" value={details.email} maxLength={254} autoComplete="off" disabled={contactLocked} onChange={(e) => set({ email: e.target.value })} />
              </Field>
              <Field label="Mobile" name="mobile" optional error={errors.mobile}>
                <TextInput type="tel" value={details.mobile} autoComplete="off" disabled={contactLocked} placeholder="0412 345 678" onChange={(e) => set({ mobile: e.target.value })} />
              </Field>
              <Field label="Role" name="role0" required error={errors.roleIds}>
                <Select
                  value={details.roleIds[0] ?? ''}
                  placeholder="Choose a role"
                  disabled={accessLocked}
                  options={roleOptions.map((r) => ({ value: r.id, label: r.name, disabled: !r.grantableByMe && !details.roleIds.includes(r.id) }))}
                  onChange={(e) => setRole(0, e.target.value)}
                />
              </Field>
              <Field label="Login access" name="loginAccess" required error={errors.loginAccess}>
                <Select
                  value={details.loginAccess}
                  placeholder={details.roleIds.length ? 'Choose login access' : 'Choose a role first'}
                  disabled={accessLocked || !details.roleIds.length}
                  options={accessOptions}
                  onChange={(e) => set({ loginAccess: e.target.value as LoginAccess })}
                />
              </Field>
              <Field label="Job title" name="jobTitle" optional error={errors.jobTitle}>
                <TextInput value={details.jobTitle} maxLength={80} disabled={!editable} onChange={(e) => set({ jobTitle: e.target.value })} />
              </Field>
            </div>
            {maxRoles > 1 && details.roleIds.length > 0 && !accessLocked ? (
              <fieldset className="stack">
                <legend className="font-semibold">Additional roles</legend>
                <small className="muted">A member can hold up to {maxRoles} roles from a permitted combination.</small>
                <div className="grid gap-2 md:grid-cols-2">
                  {roleOptions
                    .filter((r) => r.id !== details.roleIds[0])
                    .map((r) => {
                      const checked = details.roleIds.includes(r.id);
                      const full = !checked && details.roleIds.length >= maxRoles;
                      return (
                        <Checkbox
                          key={r.id}
                          label={r.name}
                          checked={checked}
                          disabled={full || (!r.grantableByMe && !checked)}
                          onChange={(e) =>
                            set({ roleIds: e.target.checked ? [...details.roleIds, r.id] : details.roleIds.filter((id) => id !== r.id) })
                          }
                        />
                      );
                    })}
                </div>
              </fieldset>
            ) : null}
            {effective.data?.combinationProblem ? (
              <Alert tone="r" title="These roles can’t be combined">
                {effective.data.combinationProblem}
              </Alert>
            ) : null}

            {!isEdit
              ? requiredTypes.map((t) => (
                  <CredentialFields
                    key={t}
                    idPrefix={`cred-${t}`}
                    draft={credentials[t] ?? emptyCredential(t)}
                    errors={credentialErrors[t] ?? {}}
                    canVerify={!!options?.canVerifyCredentials}
                    onChange={(next) => setCredentials((prev) => ({ ...prev, [t]: next }))}
                  />
                ))
              : null}
            {failure ? (
              <Alert tone="r" icon={CircleAlert}>
                {failure}
              </Alert>
            ) : null}
            <div className="between">
              <Button icon={ArrowLeft} onClick={() => void navigate(returnTo ?? '/team')}>
                Cancel
              </Button>
              {editable ? (
                isEdit ? (
                  <Button type="submit" variant="primary" icon={Save} pending={update.isPending} disabled={!dirty}>
                    Save changes
                  </Button>
                ) : (
                  <Button type="submit" variant="primary" iconAfter={ArrowRight} pending={invite.isPending} disabled={seatBlocked || !!restricted}>
                    Send invitation
                  </Button>
                )
              ) : null}
            </div>
          </form>
          {isEdit ? <MemberCredentials member={member} options={options} timeZone={timeZone} editable={editable} /> : null}
        </Panel>
        <div className="stack">
          <Panel title="Effective permissions">
            {details.roleIds.length === 0 ? (
              <p className="muted">Choose a role to see what this person can do.</p>
            ) : effective.isError ? (
              <ErrorState error={effective.error} thing="effective permissions" onRetry={() => void effective.refetch()} />
            ) : !effective.data ? (
              <SkeletonText lines={5} />
            ) : (
              <div className="stack">
                {effective.data.groups.map((g) => {
                  const row = (
                    <Item
                      key={g.module}
                      to={canSeeRoles ? `/roles/${details.roleIds[0]}` : undefined}
                      leading={<Mark icon={Briefcase} tone={g.allowed ? 'g' : 'n'} />}
                      title={g.module}
                      description={g.allowed ? g.summary : 'Not granted'}
                      trailing={
                        g.allowed ? (
                          <Pill tone="g" icon={CircleCheck}>
                            Allowed
                          </Pill>
                        ) : (
                          <Pill tone="n" icon={Minus}>
                            Denied
                          </Pill>
                        )
                      }
                    />
                  );
                  return row;
                })}
                {effective.data.requiredCredentialTypes.length ? (
                  <small className="muted">
                    Requires: {effective.data.requiredCredentialTypes.map((t) => CREDENTIAL_TYPE_LABELS[t]).join(', ')}
                  </small>
                ) : null}
              </div>
            )}
          </Panel>
          {!isEdit ? (
            <Alert tone="b" icon={Info} title="Activation link">
              {activationText}
            </Alert>
          ) : member.status === 'invited' && member.invitation ? (
            <Alert tone="b" icon={Info} title="Invitation">
              {`Sent ${formatDate(member.invitation.sentAt, { timeZone })}; expires ${formatDate(member.invitation.expiresAt, { timeZone })}. `}
              {member.invitation.status === 'bounced' ? 'The last message could not be delivered. Check the contact details and resend.' : null}
            </Alert>
          ) : null}
          {isEdit && member.openAssignments > 0 ? (
            <Alert tone="y" title="Open assignments">
              {`${member.fullName} holds ${member.openAssignments} open assignment${member.openAssignments === 1 ? '' : 's'} across ${member.openJobs} job${member.openJobs === 1 ? '' : 's'}. Reassign them from each job’s team tab before removing this person.`}
            </Alert>
          ) : null}
        </div>
      </div>
      {guard.dialog}
    </Page>
  );
}

/** Only an in-app path ("/jobs/…"), never another origin ("//host", "/\\host", "https:"). */
export function safeReturnTo(value: string | null): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null;
  return value;
}
