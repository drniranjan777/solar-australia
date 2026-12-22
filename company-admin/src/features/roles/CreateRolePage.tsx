import { Fragment, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useMe } from '@solara/api-client/react';
import { isStepUpCancelled } from '@solara/web-auth';
import { Alert, Button, ErrorState, Field, KeyValue, KeyValueList, Page, PageHeading, Panel, Select, SkeletonText, TextInput, useToast } from '@solara/ui';
import { newIdempotencyKey, usePermissionCatalogue, useRoleActions, type AccessScope, type GrantProblem, type PermissionCatalogueItem } from './api';
import { grantableFor, groupCatalogue, NOT_GRANTABLE, SCOPE_OPTIONS, TogglePill } from './roleUi';
import { useUnsavedChangesGuard } from './unsavedChanges';

const CHANNEL_OPTIONS = [
  { value: 'enabled', label: 'Enabled' },
  { value: 'disabled', label: 'Disabled' },
];

export function channelLabel(web: boolean, app: boolean): string {
  if (web && app) return 'Web and mobile';
  if (web) return 'Web only';
  if (app) return 'Mobile only';
  return 'None';
}

/** C50 Create a custom role (`/roles/new`). Every action starts denied (BRD p4). */
export default function CreateRolePage() {
  const navigate = useNavigate();
  const toast = useToast();
  const me = useMe();
  const catalogue = usePermissionCatalogue();
  const { create } = useRoleActions();
  const idempotencyKey = useRef(newIdempotencyKey());

  const [name, setName] = useState('');
  const [scope, setScope] = useState<AccessScope>('assigned');
  const [web, setWeb] = useState(false);
  const [app, setApp] = useState(true);
  const [allowed, setAllowed] = useState<Set<string>>(new Set());
  const [nameError, setNameError] = useState<string | undefined>();
  const [channelError, setChannelError] = useState<string | undefined>();
  const [problems, setProblems] = useState<GrantProblem[]>([]);
  const [failure, setFailure] = useState<string | null>(null);

  const dirty = name.trim() !== '' || allowed.size > 0 || scope !== 'assigned' || web || !app;
  const guard = useUnsavedChangesGuard(dirty);

  // Rows: keys that support an enabled channel, grouped by module.
  const visible = useMemo(
    () => (catalogue.data ?? []).filter((p) => (web && p.supportsWeb) || (app && p.supportsApp)),
    [catalogue.data, web, app],
  );
  const groups = useMemo(() => groupCatalogue(visible), [visible]);
  const enabledActions = visible.filter((p) => allowed.has(p.code)).length;

  const grantsOf = (item: PermissionCatalogueItem) => ({ permission: item.code, web: web && item.supportsWeb, app: app && item.supportsApp });

  const toggle = (code: string, on: boolean) =>
    setAllowed((prev) => {
      const next = new Set(prev);
      if (on) next.add(code);
      else next.delete(code);
      return next;
    });

  const submit = async () => {
    setProblems([]);
    setFailure(null);
    setNameError(undefined);
    setChannelError(undefined);
    const trimmed = name.trim();
    let invalid = false;
    if (trimmed.length < 2 || trimmed.length > 60) {
      setNameError('Enter a role name of 2 to 60 characters.');
      invalid = true;
    }
    if (!web && !app) {
      setChannelError('Enable web access or mobile login.');
      invalid = true;
    }
    if (invalid) return;
    try {
      await create.mutateAsync({
        name: trimmed,
        accessScope: scope,
        webAccess: web,
        appAccess: app,
        grants: visible.filter((p) => allowed.has(p.code)).map(grantsOf),
        idempotencyKey: idempotencyKey.current,
      });
      guard.release();
      toast.success('Role created. Assign it from Team members.');
      void navigate('/team');
    } catch (error) {
      if (isStepUpCancelled(error)) return;
      idempotencyKey.current = newIdempotencyKey();
      if (isApiError(error, 'DUPLICATE_ROLE_NAME')) {
        setNameError('A role with this name already exists.');
        return;
      }
      if (isApiError(error) && Array.isArray((error.details as { problems?: unknown })?.problems)) {
        setProblems((error.details as { problems: GrantProblem[] }).problems);
        return;
      }
      if (isApiError(error) && error.fieldErrors.name) {
        setNameError(error.fieldErrors.name[0]);
        return;
      }
      setFailure(isApiError(error) ? error.message : 'The role could not be created. Try again.');
    }
  };

  const labelOf = (code: string) => catalogue.data?.find((c) => c.code === code)?.label ?? code;

  return (
    <Page>
      <PageHeading title="Create a custom role" description="Choose the minimum permissions needed by this team member." />
      <div className="grid items-start gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Panel title="New role">
          <form
            className="stack"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Role name" name="name" required error={nameError}>
                <TextInput value={name} maxLength={60} autoComplete="off" onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label="Scope" name="scope">
                <Select value={scope} options={SCOPE_OPTIONS} onChange={(e) => setScope(e.target.value as AccessScope)} />
              </Field>
              <Field label="Web access" name="webAccess" error={channelError}>
                <Select value={web ? 'enabled' : 'disabled'} options={CHANNEL_OPTIONS} onChange={(e) => setWeb(e.target.value === 'enabled')} />
              </Field>
              <Field label="Mobile login" name="appAccess">
                <Select value={app ? 'enabled' : 'disabled'} options={CHANNEL_OPTIONS} onChange={(e) => setApp(e.target.value === 'enabled')} />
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
            {catalogue.isError ? (
              <ErrorState error={catalogue.error} thing="permissions" onRetry={() => void catalogue.refetch()} retrying={catalogue.isFetching} />
            ) : catalogue.isPending ? (
              <SkeletonText lines={8} />
            ) : (
              <div className="table-wrap">
                <table className="smalltable">
                  <caption className="visually-hidden">Actions this role allows</caption>
                  <thead>
                    <tr>
                      <th scope="col">Action</th>
                      <th scope="col">Access</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groups.length === 0 ? (
                      <tr>
                        <td colSpan={2}>Enable web access or mobile login to choose actions.</td>
                      </tr>
                    ) : null}
                    {groups.map((group) => (
                      <Fragment key={group.module}>
                        <tr>
                          <th scope="colgroup" colSpan={2} className="pt-3 text-left">
                            {group.module}
                          </th>
                        </tr>
                        {group.items.map((item) => (
                          <tr key={item.code}>
                            <th scope="row" className="font-normal">
                              {item.label}
                              <small className="block">{item.description}</small>
                            </th>
                            <td>
                              <TogglePill
                                on={allowed.has(item.code)}
                                onText="Allowed"
                                offText="Denied"
                                label={item.label}
                                disabledReason={!grantableFor(item, scope) && !allowed.has(item.code) ? NOT_GRANTABLE : undefined}
                                onChange={(on) => toggle(item.code, on)}
                              />
                            </td>
                          </tr>
                        ))}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="between">
              <Button icon={ArrowLeft} onClick={() => void navigate('/roles')}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" iconAfter={ArrowRight} pending={create.isPending}>
                Create role
              </Button>
            </div>
          </form>
        </Panel>
        <Panel title="Access summary">
          <KeyValueList>
            <KeyValue label="Scope" value={me.company?.tradingName ?? '—'} />
            <KeyValue label="Jobs" value={scope === 'assigned' ? 'Assigned jobs' : 'All company jobs'} />
            <KeyValue label="Channel" value={channelLabel(web, app)} />
            <KeyValue label="Enabled actions" value={String(enabledActions)} />
            <KeyValue label="Team members" value="0" />
            <KeyValue label="Platform privileges" value="None" />
          </KeyValueList>
        </Panel>
      </div>
      {guard.dialog}
    </Page>
  );
}
