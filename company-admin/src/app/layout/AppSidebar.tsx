import { useCallback, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Building2, LogOut } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useAuth, useMe } from '@solara/api-client/react';
import { EnvironmentBadge, IconButton, NavGroup, NavItem, OrgCard, Sidebar, UserBlock, useToast } from '@solara/ui';
import { activeNavEntry } from '../navigation';
import { useShell } from '../shellContext';

export const ACCOUNT_SECURITY_PATH = '/settings/security';
/**
 * Home of the portal: `/` redirects (HomeRedirect) to the first nav entry the user can see, which is the
 * dashboard once C01 is registered. Links use `/` so they never point at an unregistered route.
 */
export const DASHBOARD_PATH = '/';

/** Full name of the signed-in user, falling back to the email address. */
export function displayName(user: { firstName: string; lastName: string; email: string }): string {
  return [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email;
}

/**
 * Company switcher behaviour (company-admin-1 UI-CA-01): `POST /auth/switch-company` through
 * `useAuth().switchCompany` (new session, query cache cleared), then the dashboard of the new company.
 * A 403 means the membership is no longer active.
 */
export function useCompanySwitch() {
  const me = useMe();
  const { switchCompany } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const busy = useRef(false);
  return useCallback(
    async (companyId: string) => {
      if (busy.current || companyId === me.company?.id) return;
      const target = me.companies.find((company) => company.companyId === companyId);
      busy.current = true;
      try {
        await switchCompany(companyId);
        void navigate(DASHBOARD_PATH);
        if (target) toast.success(`You're now working in ${target.tradingName}.`);
      } catch (error) {
        if (isApiError(error) && (error.status === 403 || error.status === 404)) {
          toast.error(`You no longer have access to ${target?.tradingName ?? 'that company'}.`);
        } else {
          toast.error(isApiError(error) ? error.message : 'We couldn’t switch company. Try again.');
        }
      } finally {
        busy.current = false;
      }
    },
    [me.company?.id, me.companies, switchCompany, navigate, toast],
  );
}

/** Sidebar of every authenticated page (company-admin-1 §0.1). */
export function AppSidebar() {
  const me = useMe();
  const { signOut } = useAuth();
  const { groups } = useShell();
  const location = useLocation();
  const onSwitch = useCompanySwitch();
  const entries = useMemo(() => groups.flatMap((group) => group.entries), [groups]);
  const active = activeNavEntry(location.pathname, entries);
  const roleName = me.membership?.roles[0]?.name;
  const userCaption = me.membership?.jobTitle || roleName;
  const switchable = me.companies.length > 1;

  return (
    <Sidebar
      homeTo={DASHBOARD_PATH}
      org={
        <OrgCard
          name={me.company?.tradingName ?? ''}
          caption={roleName}
          icon={Building2}
          companies={switchable ? me.companies.map((company) => ({ id: company.companyId, name: company.tradingName, caption: company.code })) : undefined}
          currentId={me.company?.id}
          onSwitch={switchable ? (companyId) => void onSwitch(companyId) : undefined}
        />
      }
      navigationLabel="Company Admin navigation"
      user={
        <UserBlock
          name={displayName(me.user)}
          caption={userCaption ?? undefined}
          to={ACCOUNT_SECURITY_PATH}
          actions={<IconButton label="Sign out" icon={LogOut} onDark onClick={() => void signOut()} />}
        />
      }
      footer={me.environment ? <EnvironmentBadge environment={me.environment} separator="•" /> : null}
    >
      {groups.map((group) => (
        <NavGroup key={group.label} label={group.label}>
          {group.entries.map((entry) => (
            <NavItem key={entry.to} to={entry.to} label={entry.label} icon={entry.icon} active={entry === active} />
          ))}
        </NavGroup>
      ))}
    </Sidebar>
  );
}
