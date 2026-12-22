import { useNavigate } from 'react-router';
import { FilePlus2 } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import { Alert, Button, EmptyState, ErrorState, Item, Page, PageHeading, Panel, SkeletonText, formatDate, useToast } from '@solara/ui';
import { useDeclarationActions, useDeclarations, type DeclarationRoleGroup } from './api';
import { SettingsTabs, StatePill } from './shared';

function RoleCard({ group, canManage }: { group: DeclarationRoleGroup; canManage: boolean }) {
  const toast = useToast();
  const navigate = useNavigate();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const { create } = useDeclarationActions();

  const start = async () => {
    try {
      const draft = await create.mutateAsync(group.role);
      navigate(`/settings/declarations/${draft.id}`);
    } catch (error) {
      toast.error(isApiError(error) ? error.message : 'Something went wrong. Try again.');
    }
  };

  return (
    <Panel
      title={group.roleLabel}
      actions={
        canManage && !group.open ? (
          <Button icon={FilePlus2} onClick={() => void start()} pending={create.isPending && create.variables === group.role}>
            New version
          </Button>
        ) : null
      }
    >
      <ul aria-label={`${group.roleLabel} wording`}>
        {group.published ? (
          <li>
            <Item
              to={`/settings/declarations/${group.published.id}`}
              title={`${group.published.title} v${group.published.versionNo}`}
              description={`In use since ${formatDate(group.published.publishedAt, { timeZone })}${group.published.isSampleWording ? ' • sample wording' : ''}`}
              trailing={<StatePill status="published" />}
            />
          </li>
        ) : null}
        {group.open ? (
          <li>
            <Item
              to={`/settings/declarations/${group.open.id}`}
              title={`${group.open.title} v${group.open.versionNo}`}
              description={group.open.changeNote ?? 'No change note yet'}
              trailing={<StatePill status={group.open.status} />}
            />
          </li>
        ) : null}
        {group.history.map((h) => (
          <li key={h.id}>
            <Item to={`/settings/declarations/${h.id}`} title={`${h.title} v${h.versionNo}`} description={h.changeNote ?? ''} trailing={<StatePill status={h.status} />} />
          </li>
        ))}
      </ul>
      {!group.published && !group.open && !group.history.length ? <EmptyState title="No wording yet." compact /> : null}
      {group.published?.isSampleWording ? <Alert tone="y">The published wording is sample text. Replace it with the approved wording before go-live.</Alert> : null}
    </Panel>
  );
}

/** Declaration and consent wording per signer role (BRD p17-20; `/settings/declarations`). */
export default function DeclarationsPage() {
  const list = useDeclarations();
  const canManage = useCan('platform.declarations.manage');
  return (
    <Page>
      <PageHeading title="Declaration wording" description="Signers see the published wording. A second person approves every new version." />
      <SettingsTabs />
      {list.isError ? (
        <ErrorState error={list.error} thing="declaration wording" onRetry={() => void list.refetch()} />
      ) : !list.data ? (
        <SkeletonText lines={8} />
      ) : (
        <div className="grid" style={{ ['--cols' as string]: 2 }}>
          {list.data.roles.map((g) => (
            <RoleCard key={g.role} group={g} canManage={canManage} />
          ))}
        </div>
      )}
    </Page>
  );
}
