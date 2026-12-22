import { useId, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { Building2, ChevronsUpDown, X } from 'lucide-react';
import { cn } from '../../cn';
import { formatNumber } from '../../format';
import { IconButton } from '../actions/Button';
import { Avatar } from '../display/Avatar';
import { Icon, type IconComponent } from '../display/Icon';
import { Logo } from '../display/Logo';
import { Menu } from '../overlays/Menu';
import { useDeskLayout } from './DeskLayout';

export interface SidebarProps {
  /** Logo link target. Default "/". */
  homeTo?: string;
  /** <OrgCard> (workspace or company). */
  org?: ReactNode;
  /** <NavGroup> elements. */
  children: ReactNode;
  /** <UserBlock>. */
  user?: ReactNode;
  /** Shown under the navigation, above the pinned user block, e.g. <EnvironmentBadge> (spec §0.3: "under the nav"). */
  footer?: ReactNode;
  /** Accessible name of the navigation landmark. */
  navigationLabel?: string;
}

/** Sidebar content for <DeskLayout sidebar={…}>: logo, org card, navigation, user block. */
export function Sidebar({ homeTo = '/', org, children, user, footer, navigationLabel = 'Main navigation' }: SidebarProps) {
  const { setDrawerOpen } = useDeskLayout();
  return (
    <>
      <div className="desk-sidebar-top">
        <SidebarLogo to={homeTo} />
        <IconButton className="desk-sidebar-close" label="Close navigation" icon={X} onDark onClick={() => setDrawerOpen(false)} />
      </div>
      {org}
      <nav className="desk-nav" aria-label={navigationLabel}>
        {children}
      </nav>
      {footer}
      {user}
    </>
  );
}

/** Logo link at the top of the sidebar (mark only in the collapsed rail). */
export function SidebarLogo({ to = '/' }: { to?: string }) {
  return (
    <Link to={to} aria-label="Solara Bridge home" style={{ color: 'inherit', textDecoration: 'none' }}>
      <Logo />
    </Link>
  );
}

export interface OrgSwitchOption {
  id: string;
  name: string;
  caption?: string;
}

export interface OrgCardProps {
  /** Workspace or company name ("Super Admin", "Bayline Solar"). */
  name: string;
  /** Second line ("Platform workspace", "Company Admin"). */
  caption?: string;
  icon?: IconComponent;
  /** Companies the user can switch to; with more than one, the card becomes a switcher menu. */
  companies?: readonly OrgSwitchOption[];
  currentId?: string;
  onSwitch?: (id: string) => void;
}

/** `.org` card; a company switcher when the user belongs to more than one company. */
export function OrgCard({ name, caption, icon = Building2, companies, currentId, onSwitch }: OrgCardProps) {
  const { isRail } = useDeskLayout();
  const content = (
    <span className="row">
      <Icon icon={icon} />
      <span className="org-text" style={{ display: 'grid', minWidth: 0 }}>
        <b className="truncate">{name}</b>
        {caption ? <small className="truncate">{caption}</small> : null}
      </span>
    </span>
  );
  if (companies && companies.length > 1 && onSwitch) {
    return (
      <Menu
        label="Switch company"
        placement="bottom-start"
        items={companies.map((company) => ({
          type: 'radio' as const,
          id: company.id,
          label: company.name,
          checked: company.id === currentId,
          onSelect: () => {
            if (company.id !== currentId) onSwitch(company.id);
          },
        }))}
        trigger={(props) => (
          <button type="button" className="org" title={isRail ? name : undefined} aria-label={`${name}. Switch company`} {...props}>
            {content}
            <Icon icon={ChevronsUpDown} className="org-trail" />
          </button>
        )}
      />
    );
  }
  return (
    <div className="org" title={isRail ? name : undefined}>
      {content}
    </div>
  );
}

export interface NavGroupProps {
  /** Group eyebrow ("Overview", "Workspace"). */
  label: string;
  children: ReactNode;
}

/** Group of nav items under an eyebrow heading (a divider line in the collapsed rail). */
export function NavGroup({ label, children }: NavGroupProps) {
  const id = useId();
  return (
    <div className="nav-group">
      <div className="eyebrow" id={id}>
        {label}
      </div>
      <ul aria-labelledby={id}>{children}</ul>
    </div>
  );
}

/**
 * How specifically `pattern` matches `pathname`: the number of matched segments, or -1 when it does not
 * match. A pattern matches the path itself and anything below it; `:name` segments match any one segment
 * ("/companies/:companyId/credits/adjust").
 */
export function navPathMatchScore(pathname: string, pattern: string): number {
  const segments = (value: string) => value.split('?')[0]!.split('/').filter(Boolean);
  const path = segments(pathname);
  const parts = segments(pattern);
  if (parts.length > path.length) return -1;
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i]!;
    if (!part.startsWith(':') && part !== path[i]) return -1;
  }
  return parts.length;
}

/** True when `pathname` is `to` or below it (or below one of `activePaths`, which may use `:param` segments). */
export function isNavPathActive(pathname: string, to: string, options: { end?: boolean; activePaths?: readonly string[] } = {}): boolean {
  const normalise = (value: string) => (value.length > 1 ? value.replace(/\/+$/, '') : value);
  const current = normalise(pathname);
  const target = normalise(to.split('?')[0] ?? to);
  const end = options.end ?? target === '/';
  if (end ? current === target : navPathMatchScore(current, target) >= 0) return true;
  return (options.activePaths ?? []).some((path) => navPathMatchScore(current, normalise(path)) >= 0);
}

export interface NavItemProps {
  to: string;
  label: string;
  icon: IconComponent;
  /** Match the path exactly (default only for "/"). */
  end?: boolean;
  /** Extra path prefixes that highlight this entry (NavEntry.activePaths). */
  activePaths?: readonly string[];
  /** Force the active state. */
  active?: boolean;
  /** Count shown at the end (review queue size). */
  count?: number;
  /** Accessible text for the count ("4 waiting for review"). */
  countLabel?: string;
}

/** Sidebar link (`.nav`); aria-current="page" when active; label hidden in the collapsed rail. */
export function NavItem({ to, label, icon, end, activePaths, active, count, countLabel }: NavItemProps) {
  const location = useLocation();
  const { isRail } = useDeskLayout();
  const isActive = active ?? isNavPathActive(location.pathname, to, { end, activePaths });
  return (
    <li>
      <Link to={to} className={cn('nav', isActive && 'on')} aria-current={isActive ? 'page' : undefined} title={isRail ? label : undefined}>
        <Icon icon={icon} />
        <span className="nav-label">{label}</span>
        {count !== undefined && count > 0 ? (
          <span className="nav-count">
            <span aria-hidden="true">{count > 99 ? '99+' : formatNumber(count)}</span>
            <span className="visually-hidden">{countLabel ?? `, ${formatNumber(count)}`}</span>
          </span>
        ) : null}
      </Link>
    </li>
  );
}

export interface UserBlockProps {
  name: string;
  /** Role or email ("Administrator"). */
  caption?: string;
  avatarSrc?: string;
  /** Account page link. */
  to?: string;
  /** Extra controls (sign out). */
  actions?: ReactNode;
}

/** Signed-in user at the bottom of the sidebar. */
export function UserBlock({ name, caption, avatarSrc, to, actions }: UserBlockProps) {
  const { isRail } = useDeskLayout();
  const content = (
    <>
      <Avatar name={name} src={avatarSrc} />
      <span className="user-text" style={{ display: 'grid', minWidth: 0 }}>
        <b className="truncate">{name}</b>
        {caption ? <small className="truncate">{caption}</small> : null}
      </span>
    </>
  );
  return (
    <div className="user">
      {to ? (
        <Link to={to} className="row" title={isRail ? name : undefined} aria-label={caption ? `${name}, ${caption}. Account` : `${name}. Account`} style={{ color: 'inherit' }}>
          {content}
        </Link>
      ) : (
        <div className="row" title={isRail ? name : undefined}>
          {content}
        </div>
      )}
      {actions ? <div className="user-actions">{actions}</div> : null}
    </div>
  );
}

export interface EnvironmentBadgeProps {
  /** Deployment environment ("development", "staging", "production"). Nothing renders in production. */
  environment: string;
  /** Region suffix. Default "AU". */
  region?: string;
  /** Between the environment and the region: Super Admin uses "·" (default), Company Admin "•" (company-admin-1 §0.1). */
  separator?: string;
}

/** "Staging environment · AU" marker for non-production deployments (spec §0.3). */
export function EnvironmentBadge({ environment, region = 'AU', separator = '·' }: EnvironmentBadgeProps) {
  const value = environment.trim().toLowerCase();
  if (!value || value === 'production' || value === 'prod') return null;
  const name = value.charAt(0).toUpperCase() + value.slice(1);
  return (
    <span className="env-badge" role="note">
      {`${name} environment ${separator} ${region}`}
    </span>
  );
}
