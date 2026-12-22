import { Fragment, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Check, ChevronRight, CircleDot, Info, Lock, Minus, Plus, Trash2 } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import { isStepUpCancelled } from '@solara/web-auth';
import {
  Alert,
  Button,
  ButtonLink,
  ConfirmDialog,
  ErrorState,
  Field,
  Icon,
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
  useToast,
} from '@solara/ui';
import {
  useRole,
  usePermissionCatalogue,
  useRoleActions,
  useRoles,
  type AccessScope,
  type GrantProblem,
  type PermissionCatalogueItem,
  type RoleDetail,
} from './api';
import { grantableFor, groupCatalogue, NOT_GRANTABLE, peopleLabel, roleIcon, SCOPE_OPTIONS, TogglePill } from './roleUi';
import { useUnsavedChangesGuard } from './unsavedChanges';

type Cells = Record<string, { web: boolean; app: boolean }>;

function cellsOf(role: RoleDetail): Cells {
  const out: Cells = {};
  for (const g of role.grants) out[g.permission] = { web: g.web, app: g.app };
  return out;
}

function sameCells(a: Cells, b: Cells): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    const x = a[k] ?? { web: false, app: false };
    const y = b[k] ?? { web: false, app: false };
    if (x.web !== y.web || x.app !== y.app) return false;
  }
  return true;
}

/** C26 Roles & permissions (`/roles`, `/roles/:roleId`). */
export default function RolesPage() {
  const { roleId } = useParams();
  const navigate = useNavigate();
  const me = useMe();
  const canManage = useCan('roles.manage');
  const roles = useRoles();
  const catalogue = usePermissionCatalogue();

  // `/roles` selects the first custom role, else the first role (spec).
  useEffect(() => {
    if (roleId || !roles.data?.length) return;
    const first = roles.data.find((r) => !r.isSystem) ?? roles.data[0];
    void navigate(`/roles/${first.id}`, { replace: true });
  }, [roleId, roles.data, navigate]);

  const companyName = me.company?.tradingName ?? 'your company';

  return (
    <Page>
      <PageHeading
        title="Roles & permissions"
        description={`Create custom roles within ${companyName}. Platform settings remain restricted.`}
        actions={
          canManage ? (
            <ButtonLink to="/roles/new" variant="primary" icon={Plus}>
              Create role
            </ButtonLink>
          ) : null
        }
      />
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_2fr]">
        <Panel title="Company roles">
          {roles.isError ? (
            <ErrorState error={roles.error} thing="roles" onRetry={() => void roles.refetch()} retrying={roles.isFetching} />
          ) : roles.isPending ? (
            <SkeletonText lines={6} />
          ) : (
            <nav aria-label="Company roles" className="stack">
              {roles.data.map((role) => {
                const selected = role.id === roleId;
                return (
                  <Item
                    key={role.id}
                    to={`/roles/${role.id}`}
                    className={selected ? 'is-current' : undefined}
                    leading={<Mark icon={roleIcon(role)} tone={role.isSystem ? 'n' : selected ? 'b' : 'g'} />}
                    title={role.name}
                    description={peopleLabel(role.memberCount)}
                    trailing={
                      role.isSystem ? (
                        <Pill tone="n" icon={Minus}>
                          System
                        </Pill>
                      ) : selected ? (
                        <Pill tone="b" icon={CircleDot}>
                          Editing
                        </Pill>
                      ) : (
                        <Icon icon={ChevronRight} />
                      )
                    }
                  />
                );
              })}
            </nav>
          )}
        </Panel>
        {roleId ? <RoleEditorPanel key={roleId} roleId={roleId} canManage={canManage} catalogue={catalogue.data} catalogueError={catalogue.isError} /> : <Panel title="Edit role"><SkeletonText lines={8} /></Panel>}
      </div>
    </Page>
  );
}

function RoleEditorPanel({ roleId, canManage, catalogue, catalogueError }: { roleId: string; canManage: boolean; catalogue?: PermissionCatalogueItem[]; catalogueError: boolean }) {
  const role = useRole(roleId);
  if (role.isError) {
    if (isApiError(role.error, 'NOT_FOUND')) return <NotFoundState backTo="/roles" backLabel="Back to roles" />;
    return (
      <Panel title="Edit role">
        <ErrorState error={role.error} thing="role" onRetry={() => void role.refetch()} retrying={role.isFetching} />
      </Panel>
    );
  }
  if (catalogueError) {
    return (
      <Panel title="Edit role">
        <ErrorState thing="permission catalogue" />
      </Panel>
    );
  }
  if (role.isPending || !catalogue) {
    return (
      <Panel title="Edit role">
        <SkeletonText lines={8} />
      </Panel>
    );
  }
  return <RoleEditor key={`${role.data.id}:${role.data.rowVersion}`} role={role.data} catalogue={catalogue} canManage={canManage} onReload={() => void role.refetch()} />;
}

function RoleEditor({ role, catalogue, canManage, onReload }: { role: RoleDetail; catalogue: PermissionCatalogueItem[]; canManage: boolean; onReload: () => void }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { update, remove } = useRoleActions();
  const editable = role.canEdit && canManage;
  const initialCells = useMemo(() => cellsOf(role), [role]);
  const [name, setName] = useState(role.name);
  const [scope, setScope] = useState<AccessScope>(role.accessScope);
  const [cells, setCells] = useState<Cells>(initialCells);
  const [nameError, setNameError] = useState<string | undefined>();
  const [problems, setProblems] = useState<GrantProblem[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [impact, setImpact] = useState<{ membersAffected: number; openAssignments: number } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const dirty = editable && (name.trim() !== role.name || scope !== role.accessScope || !sameCells(cells, initialCells));
  const guard = useUnsavedChangesGuard(dirty);
  const groups = useMemo(() => groupCatalogue(catalogue), [catalogue]);

  const set = (code: string, channel: 'web' | 'app', on: boolean) =>
    setCells((prev) => {
      const current = prev[code] ?? { web: false, app: false };
      return { ...prev, [code]: { ...current, [channel]: on } };
    });

  const grants = Object.entries(cells)
    .filter(([, c]) => c.web || c.app)
    .map(([permission, c]) => ({ permission, web: c.web, app: c.app }));
  const webAccess = grants.some((g) => g.web);
  const appAccess = grants.some((g) => g.app);

  const save = async (confirmImpact = false) => {
    setProblems([]);
    setFailure(null);
    setNameError(undefined);
    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 60) {
      setNameError('Enter a role name of 2 to 60 characters.');
      return;
    }
    if (!webAccess && !appAccess) {
      setFailure('Allow at least one permission on the web portal or the field app.');
      return;
    }
    try {
      const saved = await update.mutateAsync({
        roleId: role.id,
        name: trimmed,
        description: role.description,
        icon: role.icon,
        accessScope: scope,
        webAccess,
        appAccess,
        grants,
        rowVersion: role.rowVersion,
        confirmImpact,
      });
      setImpact(null);
      guard.release();
      toast.success(`${saved.name} role saved`);
    } catch (error) {
      if (isStepUpCancelled(error)) return;
      if (isApiError(error, 'IMPACT_CONFIRMATION_REQUIRED')) {
        const d = (error.details ?? {}) as { membersAffected?: number; openAssignments?: number };
        setImpact({ membersAffected: d.membersAffected ?? 0, openAssignments: d.openAssignments ?? 0 });
        return;
      }
      setImpact(null);
      if (isApiError(error, 'STALE_VERSION')) {
        setStale(true);
        return;
      }
      if (isApiError(error, 'DUPLICATE_ROLE_NAME')) {
        setNameError('A role with this name already exists.');
        return;
      }
      if (isApiError(error) && Array.isArray((error.details as { problems?: unknown })?.problems)) {
        setProblems((error.details as { problems: GrantProblem[] }).problems);
        return;
      }
      setFailure(isApiError(error) ? error.message : 'The role could not be saved. Try again.');
    }
  };

  const destroy = async () => {
    try {
      await remove.mutateAsync({ roleId: role.id, rowVersion: role.rowVersion });
      guard.release();
      toast.success(`${role.name} role deleted`);
      void navigate('/roles', { replace: true });
    } catch (error) {
      if (isStepUpCancelled(error)) return;
      setConfirmDelete(false);
      setFailure(isApiError(error) ? error.message : 'The role could not be deleted. Try again.');
    }
  };

  const readOnlyReason = role.isSystem ? 'System role permissions are fixed.' : undefined;
  const labelOf = (code: string) => catalogue.find((c) => c.code === code)?.label ?? code;

  return (
    <Panel
      title={editable ? 'Edit role' : role.name}
      actions={
        editable && role.canDelete ? (
          <Button variant="danger" icon={Trash2} onClick={() => setConfirmDelete(true)}>
            Delete role
          </Button>
        ) : null
      }
    >
      <div className="stack">
        {stale ? (
          <Alert tone="y" title="This role was changed by someone else" actions={<Button onClick={onReload}>Reload</Button>}>
            Reload to see the latest version, then make your changes again.
          </Alert>
        ) : null}
        {role.isSystem ? (
          <Alert tone="n" icon={Lock} title="System role">
            {role.code === 'company_admin'
              ? 'Company Admin permissions are fixed. At least one active Company Admin is required.'
              : `${role.name} permissions are fixed. Create a custom role to grant a different set.`}
          </Alert>
        ) : !canManage ? (
          <Alert tone="n" icon={Lock} title="Read only">
            You can view roles. Ask a Company Admin to change them.
          </Alert>
        ) : null}
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Role name" name="role-name" required error={nameError}>
            <TextInput value={name} maxLength={60} disabled={!editable} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Access scope" name="role-scope">
            <Select value={scope} disabled={!editable} options={SCOPE_OPTIONS} onChange={(e) => setScope(e.target.value as AccessScope)} />
          </Field>
        </div>
        {problems.length ? (
          <Alert tone="r" title="Some permissions can’t be granted">
            <ul className="list-disc pl-5">
              {problems.map((p) => (
                <li key={`${p.permission}:${p.code}`}>
                  {labelOf(p.permission)}: {p.message}
                </li>
              ))}
            </ul>
          </Alert>
        ) : null}
        {failure ? <Alert tone="r">{failure}</Alert> : null}
        <div className="table-wrap">
          <table className="smalltable">
            <caption className="visually-hidden">Permissions of {role.name} by channel</caption>
            <thead>
              <tr>
                <th scope="col">Permission</th>
                <th scope="col">Mobile app</th>
                <th scope="col">Web portal</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((group) => (
                <Fragment key={group.module}>
                  <tr>
                    <th scope="colgroup" colSpan={3} className="pt-3 text-left">
                      {group.module}
                    </th>
                  </tr>
                  {group.items.map((item) => {
                    const cell = cells[item.code] ?? { web: false, app: false };
                    const notGrantable = !grantableFor(item, scope);
                    return (
                      <tr key={item.code}>
                        <th scope="row" className="font-normal">
                          {item.label}
                          {item.regulated ? <small className="block">Also needs a verified credential and the job assignment.</small> : null}
                        </th>
                        <td>
                          <TogglePill
                            on={cell.app}
                            label={`${item.label} in the field app`}
                            readOnly={!editable}
                            lockedReason={item.supportsApp ? undefined : `${item.label} is only available in the web portal`}
                            disabledReason={notGrantable && !cell.app ? NOT_GRANTABLE : undefined}
                            onChange={(on) => set(item.code, 'app', on)}
                          />
                        </td>
                        <td>
                          <TogglePill
                            on={cell.web}
                            label={`${item.label} in the web portal`}
                            readOnly={!editable}
                            lockedReason={item.supportsWeb ? undefined : `${item.label} is only available in the field app`}
                            disabledReason={notGrantable && !cell.web ? NOT_GRANTABLE : undefined}
                            onChange={(on) => set(item.code, 'web', on)}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        <Alert tone="b" icon={Info} title="Protected permissions">
          Only Super Admin can create global tasks, change equipment records or set STC prices.
        </Alert>
        {readOnlyReason ? null : editable ? (
          <div className="flex justify-end">
            <Button variant="primary" icon={Check} pending={update.isPending && !impact} onClick={() => void save()} disabled={!dirty}>
              Save role
            </Button>
          </div>
        ) : null}
      </div>

      <ConfirmDialog
        open={!!impact}
        onClose={() => setImpact(null)}
        onConfirm={() => save(true)}
        title={`Apply changes to ${impact?.membersAffected ?? 0} ${impact?.membersAffected === 1 ? 'person' : 'people'}?`}
        description={`${impact?.openAssignments ?? 0} open assignment${impact?.openAssignments === 1 ? ' uses' : 's use'} these permissions. Reassign them from the job team tab if needed.`}
        confirmLabel="Apply"
        pending={update.isPending}
        closeOnConfirm={false}
      />
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={destroy}
        title={`Delete ${role.name}?`}
        description="Nobody holds this role. It will no longer be available when assigning roles."
        confirmLabel="Delete role"
        confirmIcon={Trash2}
        tone="danger"
        pending={remove.isPending}
        closeOnConfirm={false}
      />
      {guard.dialog}
    </Panel>
  );
}
