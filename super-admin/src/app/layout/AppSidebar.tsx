import { LogOut, PanelsTopLeft } from 'lucide-react';
import { useAuth, useMe } from '@solara/api-client/react';
import { EnvironmentBadge, IconButton, NavGroup, NavItem, OrgCard, Sidebar, UserBlock } from '@solara/ui';
import { useLocation } from 'react-router';
import { activeNavTarget } from '../navigation';
import { useShell } from '../shellContext';

export const ACCOUNT_SECURITY_PATH = '/account/security';

/** Sidebar of every authenticated page (super-admin-1 §0.3). */
export function AppSidebar() {
  const me = useMe();
  const { signOut } = useAuth();
  const { groups } = useShell();
  const { pathname } = useLocation();
  const activeTo = activeNavTarget(pathname, groups);
  const fullName = [me.user.firstName, me.user.lastName].filter(Boolean).join(' ') || me.user.email;
  return (
    <Sidebar
      homeTo="/"
      org={<OrgCard name="Super Admin" caption="Platform workspace" icon={PanelsTopLeft} />}
      navigationLabel="Super Admin navigation"
      user={
        <UserBlock
          name={fullName}
          caption={me.platformRole?.name ?? undefined}
          to={ACCOUNT_SECURITY_PATH}
          actions={<IconButton label="Sign out" icon={LogOut} onDark onClick={() => void signOut()} />}
        />
      }
      footer={me.environment ? <EnvironmentBadge environment={me.environment} /> : null}
    >
      {groups.map((group) => (
        <NavGroup key={group.label} label={group.label}>
          {group.entries.map((entry) => (
            <NavItem key={entry.to} to={entry.to} label={entry.label} icon={entry.icon} activePaths={entry.activePaths} active={entry.to === activeTo} />
          ))}
        </NavGroup>
      ))}
    </Sidebar>
  );
}
