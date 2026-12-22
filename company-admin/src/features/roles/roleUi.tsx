import type { KeyboardEvent, MouseEvent } from 'react';
import {
  BadgeCheck,
  Briefcase,
  CalendarDays,
  Camera,
  CircleCheck,
  ClipboardCheck,
  HardHat,
  Lock,
  Minus,
  PencilRuler,
  Shield,
  Users,
  Wallet,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { Icon, Tooltip } from '@solara/ui';
import type { AccessScope, PermissionCatalogueItem, RoleSummary } from './api';

/** Icon keys a custom role may use (backend ROLE_ICONS) and the system role icons (C26 marks). */
export const ROLE_ICONS: Record<string, LucideIcon> = {
  shield: Shield,
  'hard-hat': HardHat,
  wrench: Wrench,
  'pencil-ruler': PencilRuler,
  zap: Zap,
  'clipboard-check': ClipboardCheck,
  camera: Camera,
  briefcase: Briefcase,
  wallet: Wallet,
  users: Users,
  'calendar-days': CalendarDays,
  'badge-check': BadgeCheck,
};

const SYSTEM_ICONS: Record<string, string> = {
  company_admin: 'shield',
  installer: 'hard-hat',
  technician: 'wrench',
  designer: 'pencil-ruler',
  electrician: 'zap',
  reviewer: 'clipboard-check',
  operations_coordinator: 'calendar-days',
  finance: 'wallet',
};

export function roleIcon(role: Pick<RoleSummary, 'icon' | 'code'>): LucideIcon {
  const key = role.icon ?? (role.code ? SYSTEM_ICONS[role.code] : undefined) ?? 'badge-check';
  return ROLE_ICONS[key] ?? BadgeCheck;
}

export function peopleLabel(n: number): string {
  return `${n} ${n === 1 ? 'person' : 'people'}`;
}

export const SCOPE_OPTIONS: Array<{ value: AccessScope; label: string }> = [
  { value: 'assigned', label: 'Assigned jobs' },
  { value: 'company', label: 'All company jobs' },
];

export const NOT_GRANTABLE = 'You can’t grant a permission you don’t hold.';

/** Catalogue grouped by module in catalogue order. */
export function groupCatalogue(items: readonly PermissionCatalogueItem[]): Array<{ module: string; items: PermissionCatalogueItem[] }> {
  const groups: Array<{ module: string; items: PermissionCatalogueItem[] }> = [];
  for (const item of items) {
    const group = groups.find((g) => g.module === item.module);
    if (group) group.items.push(item);
    else groups.push({ module: item.module, items: [item] });
  }
  return groups;
}

/** Whether the caller may grant the permission for a role with this access scope (single-scope keys keep their scope). */
export function grantableFor(item: PermissionCatalogueItem, accessScope: AccessScope): boolean {
  const scope = item.scopes.length === 1 ? item.scopes[0] : accessScope;
  return item.grantableScopes.includes(scope);
}

export interface TogglePillProps {
  on: boolean;
  onChange?: (on: boolean) => void;
  /** Accessible name, e.g. "Capture site evidence in the field app". */
  label: string;
  onText?: string;
  offText?: string;
  /** Read-only (system role or no roles.manage). */
  readOnly?: boolean;
  /** Not supported on this channel: a lock pill with the reason as tooltip. */
  lockedReason?: string;
  /** Can't be changed by this user: the reason shows as tooltip. */
  disabledReason?: string;
}

/**
 * C26/C50 matrix cell: a pill toggle (`role="switch"`) reading "Allowed" (g, circle-check) or
 * "Off"/"Denied" (n, minus). Locked and disabled cells keep focus for their tooltip (aria-disabled).
 */
export function TogglePill({ on, onChange, label, onText = 'Allowed', offText = 'Off', readOnly, lockedReason, disabledReason }: TogglePillProps) {
  if (lockedReason) {
    return (
      <Tooltip content={lockedReason}>
        <button type="button" className="pill n" aria-disabled="true" aria-label={`${label}: not available`} onClick={(e) => e.preventDefault()}>
          <Icon icon={Lock} />
          Off
        </button>
      </Tooltip>
    );
  }
  const blocked = readOnly || !!disabledReason;
  const toggle = (event: MouseEvent<HTMLButtonElement> | KeyboardEvent<HTMLButtonElement>) => {
    event.preventDefault();
    if (!blocked) onChange?.(!on);
  };
  const button = (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      aria-disabled={blocked || undefined}
      className={`pill ${on ? 'g' : 'n'}`}
      onClick={toggle}
    >
      <Icon icon={on ? CircleCheck : Minus} />
      {on ? onText : offText}
    </button>
  );
  return disabledReason && !readOnly ? <Tooltip content={disabledReason}>{button}</Tooltip> : button;
}
